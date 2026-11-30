/*
 * Copyright 2026 Seillen Ltd
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * The Temporal ExecutionPort adapter: start, signal, cancel,
 * query and describe durable runs on the local Temporal dev server (or
 * any cluster) through the self-healing client holder. Cancellation is
 * the engine's cooperative helixCancelSignal, mirroring the origin,
 * so runs finalise their own state as cancelled.
 */
import {
  ApplicationFailure, Client, Connection, WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError,
  type WorkflowExecutionDescription,
  WorkflowUpdateFailedError, WorkflowUpdateRPCTimeoutOrCancelledError,
} from '@temporalio/client';
import {
  isMetisWorkflowType,
  MetisRunTargetError,
  type ApiRunResult,
  type ExecutionPort,
  type ExecutionStatusValue,
  type NativeApproval,
  type NativeApprovalDecision,
  type NativeApprovalResult,
  type NativeGreetingReplyResult,
  type NativeRunAction,
  type NativeRunActionResult,
  type NativeRunTrace,
  type NativePendingActivity,
  type StartExecutionRequest,
  type TemporalExecutionSummary,
} from '@mindlynx/metis-ports';
import { isNativeGreeting, localizeGreetingSteps, readNativeGreeting } from './native-greeting.js';
import { isModelLifecycle, modelLifecycleState, submitModelLifecycleDecision } from './native-model-approval.js';
import { projectNativeRunSteps, readNativeRunHistory } from './native-run-trace.js';
import { SelfHealing } from './self-heal.js';
import { readVisibilityPage } from './temporal-visibility.js';

export interface TemporalAdapterOptions {
  address?: string;
  namespace?: string;
  taskQueue?: string;
  /** Inject an existing client (tests, embedded runtimes). */
  client?: Client;
}

const STATUS_MAP: Record<string, ExecutionStatusValue> = {
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  TERMINATED: 'terminated',
  CONTINUED_AS_NEW: 'running',
  TIMED_OUT: 'failed',
};

function visibilityStatus(status: string): TemporalExecutionSummary['status'] {
  if (status === 'CONTINUED_AS_NEW') return 'continued_as_new';
  if (status === 'TIMED_OUT') return 'timed_out';
  return STATUS_MAP[status] ?? 'running';
}

function nativeRunInfo(description: WorkflowExecutionDescription): NonNullable<NativeRunTrace['info']> {
  const raw = description.raw?.pendingActivities ?? [];
  const states = ['unknown', 'scheduled', 'started', 'cancel_requested'] as const;
  const { parentExecution } = description;
  const parent = parentExecution?.workflowId && parentExecution.runId
    ? { workflowId: parentExecution.workflowId, runId: parentExecution.runId }
    : undefined;
  return {
    taskQueue: description.taskQueue,
    startTime: description.startTime?.toISOString(),
    closeTime: description.closeTime?.toISOString(),
    historyLength: description.historyLength,
    parent,
    pendingActivityCount: raw.length,
    // This is metadata only. Heartbeat details and failures can contain
    // inputs, credentials or other data that the native projection omits.
    pendingActivities: raw.slice(0, 30).map((activity, index): NativePendingActivity => ({
      id: activity.activityId ?? String(index + 1),
      type: activity.activityType?.name ?? '',
      state: states[Number(activity.state)] ?? 'unknown',
      attempt: activity.attempt ?? undefined,
      maximumAttempts: activity.maximumAttempts ?? undefined,
    })),
  };
}

async function verifyMetisTarget(handle: ReturnType<Client['workflow']['getHandle']>, runId: string, needsRunning: boolean) {
  const description = await handle.describe().catch((error: unknown) => {
    if (error instanceof WorkflowNotFoundError) throw new MetisRunTargetError('not_found');
    throw error;
  });
  if (description.runId !== runId || !isMetisWorkflowType(description.type)) throw new MetisRunTargetError('not_found');
  if (needsRunning && description.status.name !== 'RUNNING') throw new MetisRunTargetError('not_running');
  return description;
}

export class TemporalExecutionAdapter implements ExecutionPort {
  private readonly holder: SelfHealing<Client>;
  private readonly taskQueue: string;
  readonly namespace: string;

  constructor(options: TemporalAdapterOptions = {}) {
    this.taskQueue = options.taskQueue ?? 'metis-workflow-tasks';
    this.namespace = options.client?.workflow.options?.namespace ?? options.namespace ?? 'default';
    this.holder = new SelfHealing<Client>(
      async () => {
        if (options.client) return options.client;
        const connection = await Connection.connect({
          address: options.address ?? 'localhost:7233',
        });
        return new Client({ connection, namespace: this.namespace });
      },
      // Only what this builder opened. An injected client belongs to the caller
      // (tests, the collapsed runtime) and closing it would take their channel
      // down with ours.
      async (client) => {
        if (!options.client) await client.connection.close();
      },
    );
  }

  async start(
    request: StartExecutionRequest & Record<string, unknown>,
  ): Promise<{ executionId: string; runId?: string; alreadyStarted?: boolean }> {
    try {
      const runId = await this.holder.withSelfHeal(async (client) => {
        const handle = await client.workflow.start(request.workflowType, {
          args: [request],
          workflowId: request.executionId,
          taskQueue: this.taskQueue,
          // Temporal's default is ALLOW_DUPLICATE, which only refuses a start
          // while the first run is still OPEN. A webhook sender retries a
          // delivery whose response was slow, by which time the first run has
          // usually closed, so the id alone would not have deduplicated
          // anything. REJECT_DUPLICATE is what makes the id a dedup key.
          ...(request.rejectDuplicate ? { workflowIdReusePolicy: 'REJECT_DUPLICATE' as const } : {}),
        });
        return handle.firstExecutionRunId;
      });
      return { executionId: request.executionId, runId };
    } catch (error) {
      if (!request.rejectDuplicate || !(error instanceof WorkflowExecutionAlreadyStartedError)) {
        throw error;
      }
      // The caller asked for at-most-once under this id and got it.
      return { executionId: request.executionId, alreadyStarted: true };
    }
  }

  /**
   * Start a synchronous api workflow and await apiend's response, bounded by
   * waitMs. The workflow's own deadline still runs inside; this is the caller-
   * side ceiling so a stuck run cannot block the HTTP request forever.
   */
  async startApiAndWait(request: StartExecutionRequest, waitMs: number): Promise<ApiRunResult> {
    return this.holder.withSelfHeal(async (client) => {
      const handle = await client.workflow.start('helixApiWorkflow', {
        args: [request],
        workflowId: request.executionId,
        taskQueue: this.taskQueue,
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), waitMs);
      });
      try {
        const raced = await Promise.race([handle.result(), timeout]);
        if ((raced as { timedOut?: boolean }).timedOut) {
          return { executionId: request.executionId, status: 'failed', timedOut: true };
        }
        const result = raced as { status: 'completed' | 'failed'; response?: unknown; statusCode?: number };
        return {
          executionId: request.executionId,
          status: result.status,
          response: result.response,
          statusCode: result.statusCode,
        };
      } finally {
        clearTimeout(timer);
      }
    });
  }

  /** List executions straight from Temporal's visibility API (the UI view).
   *  `query.query` is a visibility filter (e.g. `ExecutionStatus="Running"`). */
  async list(query: { limit?: number; query?: string } = {}): Promise<TemporalExecutionSummary[]> {
    return this.holder.withSelfHeal(async (client) => {
      const limit = query.limit ?? 50;
      const out: TemporalExecutionSummary[] = [];
      for await (const execution of client.workflow.list({
        pageSize: Math.min(limit, 100),
        ...(query.query ? { query: query.query } : {}),
      })) {
        out.push({
          workflowId: execution.workflowId,
          runId: execution.runId,
          type: execution.type,
          status: visibilityStatus(execution.status.name),
          startTime: execution.startTime?.toISOString(),
          closeTime: execution.closeTime?.toISOString(),
          historyLength: execution.historyLength,
          taskQueue: execution.taskQueue,
        });
        if (out.length >= limit) break;
      }
      return out;
    });
  }

  listPage(options: Parameters<NonNullable<ExecutionPort['listPage']>>[0]) {
    return this.holder.withSelfHeal((client) => readVisibilityPage(client, this.namespace, options));
  }

  async nativeRunTrace(workflowId: string, runId: string): Promise<NativeRunTrace | undefined> {
    return this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(workflowId, runId);
      const snapshot = await client.connection.withDeadline(Date.now() + 8000, async () => {
        const description = await handle.describe();
        if (description.runId !== runId || isMetisWorkflowType(description.type)) return undefined;
        const history = await readNativeRunHistory(client, this.namespace, workflowId, runId);
        return { description, history };
      }).catch((error: unknown) => {
        if (error instanceof WorkflowNotFoundError) return undefined;
        throw error;
      });
      if (!snapshot) return undefined;

      const { description, history } = snapshot;
      const status = description.status.name;
      const info = nativeRunInfo(description);
      const closed = description.closeTime !== undefined;
      const { steps, truncated } = projectNativeRunSteps(history.events, closed);
      const partial = history.truncated || truncated;
      if (isNativeGreeting(description)) {
        const greeting = await client.connection.withDeadline(Date.now() + 2000, () => readNativeGreeting(
          description, () => handle.query('status'), () => client.workflow.getHandle(workflowId, runId, { followRuns: false }).result(),
        )).catch(() => undefined);
        return {
          workflowId, runId, workflowType: description.type, status, steps: localizeGreetingSteps(steps, greeting),
          truncated: partial, greeting: greeting ?? null, info,
        };
      }
      const model = status === 'RUNNING' && isModelLifecycle(description)
        ? await client.connection.withDeadline(Date.now() + 1500, () => handle.query('status')).then(modelLifecycleState, () => null)
        : undefined;
      if (!partial && model?.step) steps.push(model.step);
      return {
        workflowId, runId, workflowType: description.type, status, steps, truncated: partial, info,
        nativeApproval: model === null ? null : model?.approval,
      };
    });
  }

  async nativeApproval(run: TemporalExecutionSummary): Promise<NativeApproval | null | undefined> {
    if (run.status !== 'running' || !isModelLifecycle(run)) return undefined;
    return this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(run.workflowId, run.runId);
      const model = modelLifecycleState(await client.connection.withDeadline(Date.now() + 1500, () => handle.query('status')));
      return model === null ? null : model.approval;
    }).catch((error: unknown) => error instanceof WorkflowNotFoundError ? undefined : null);
  }

  async decideNativeApproval(workflowId: string, runId: string, decision: NativeApprovalDecision): Promise<NativeApprovalResult> {
    return this.holder.withSelfHeal((client) => submitModelLifecycleDecision(client, workflowId, runId, decision));
  }

  async replyToNativeGreeting(workflowId: string, runId: string, reply: string): Promise<NativeGreetingReplyResult> {
    return this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(workflowId, runId);
      try {
        return await client.connection.withDeadline(Date.now() + 8000, async () => {
          const description = await handle.describe();
          if (description.runId !== runId || !isNativeGreeting(description)) return 'not_found';
          if (description.status.name !== 'RUNNING') return 'not_waiting';
          await handle.executeUpdate('submit_reply', { args: [reply] });
          return 'submitted';
        });
      } catch (error) {
        if (error instanceof WorkflowNotFoundError) return 'not_found';
        if (error instanceof WorkflowUpdateRPCTimeoutOrCancelledError) return 'not_confirmed';
        if (error instanceof WorkflowUpdateFailedError && error.cause instanceof ApplicationFailure
          && error.cause.type === 'NotWaiting') return 'not_waiting';
        throw error;
      }
    });
  }

  async nativeRunAction(
    action: NativeRunAction, workflowId: string, runId: string, reason?: string,
  ): Promise<NativeRunActionResult> {
    return this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(workflowId, runId);
      try {
        return await client.connection.withDeadline(Date.now() + 8000, async () => {
          const description = await handle.describe();
          if (description.runId !== runId || isMetisWorkflowType(description.type)) return 'not_found';
          if (description.status.name !== 'RUNNING') return 'not_running';
          if (action === 'cancel') await handle.cancel();
          else await handle.terminate(reason ?? 'terminated via Metis');
          return 'accepted';
        });
      } catch (error) {
        // A run can close between describe and the stop request. Do not retry
        // against a different run, even if the same workflow ID is now open.
        if (error instanceof WorkflowNotFoundError) return 'not_found';
        throw error;
      }
    });
  }

  async signal(
    executionId: string,
    signalName: string,
    payload?: Record<string, unknown>,
  ): Promise<void> {
    await this.holder.withSelfHeal(async (client) => {
      await client.workflow.getHandle(executionId).signal(signalName, payload);
    });
  }

  async cancel(executionId: string, reason?: string, runId?: string): Promise<void> {
    await this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(executionId, runId);
      if (runId) await verifyMetisTarget(handle, runId, true);
      await handle.signal('helixCancelSignal', { cancelledBy: 'api', reason: reason ?? 'cancelled via the control plane' });
    });
  }

  async queryStatus(executionId: string): Promise<ExecutionStatusValue> {
    return this.holder.withSelfHeal(async (client) => {
      const description = await client.workflow.getHandle(executionId).describe();
      return STATUS_MAP[description.status.name] ?? 'running';
    });
  }

  /** Hard stop: Temporal terminate (the workflow gets no say - use for stuck runs). */
  async terminate(executionId: string, reason?: string, runId?: string): Promise<void> {
    await this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(executionId, runId);
      if (runId) await verifyMetisTarget(handle, runId, true);
      await handle.terminate(reason ?? 'terminated via mission control');
    });
  }

  /** Reset to the first workflow task via raw gRPC (no high-level helper exists). */
  async reset(executionId: string, reason?: string, runId?: string): Promise<{ runId: string }> {
    return this.holder.withSelfHeal(async (client) => {
      const handle = client.workflow.getHandle(executionId, runId);
      const description = runId ? await verifyMetisTarget(handle, runId, false) : await handle.describe();
      // protobufjs typings: the request wants a Long for the event id and the
      // service method is dual-overloaded; runtime accepts plain numbers.
      const response = (await client.workflowService.resetWorkflowExecution({
        namespace: this.namespace,
        workflowExecution: { workflowId: executionId, runId: description.runId },
        reason: reason ?? 'reset via mission control',
        // Reset to the first workflow task: re-run the whole definition.
        workflowTaskFinishEventId: 3,
        requestId: `reset-${executionId}-${Date.now()}`,
      } as never)) as { runId?: string };
      return { runId: response.runId ?? '' };
    });
  }

  /** Visibility counts per status - the mission-control headline row. */
  async countByStatus(): Promise<Record<string, number>> {
    return this.holder.withSelfHeal(async (client) => {
      const namespace = this.namespace;
      const statuses = ['Running', 'Completed', 'Failed', 'Canceled', 'Terminated', 'TimedOut', 'ContinuedAsNew'];
      const counts: Record<string, number> = {};
      await Promise.all(
        statuses.map(async (status) => {
          const response = (await client.workflowService.countWorkflowExecutions({
            namespace,
            query: `ExecutionStatus="${status}"`,
          } as never)) as { count?: number | { toNumber(): number } };
          const count = response.count;
          counts[status.toLowerCase()] =
            typeof count === 'object' && count !== null ? count.toNumber() : Number(count ?? 0);
        }),
      );
      return counts;
    });
  }

  /** Worker health: who is polling the task queue right now. */
  async taskQueueHealth(): Promise<{
    taskQueue: string;
    pollers: { identity: string; lastAccessTime?: string }[];
  }> {
    return this.holder.withSelfHeal(async (client) => {
      const response = (await client.workflowService.describeTaskQueue({
        namespace: this.namespace,
        taskQueue: { name: this.taskQueue },
        taskQueueType: 1, // WORKFLOW task queue
        includeTaskQueueStatus: true,
      } as never)) as {
        pollers?: { identity?: string; lastAccessTime?: { seconds?: number | { toNumber(): number } } }[];
        taskQueueStatus?: { backlogCountHint?: number | { toNumber(): number } };
        stats?: {
          approximateBacklogCount?: number | { toNumber(): number };
          approximateBacklogAge?: { seconds?: number | { toNumber(): number } };
        };
      };
      const pollers = (response.pollers ?? []).map((poller) => {
        const seconds = poller.lastAccessTime?.seconds;
        const epoch = typeof seconds === 'object' && seconds !== null ? seconds.toNumber() : Number(seconds ?? 0);
        return {
          identity: poller.identity ?? 'unknown',
          lastAccessTime: epoch > 0 ? new Date(epoch * 1000).toISOString() : undefined,
        };
      });
      const asNumber = (value: number | { toNumber(): number } | undefined): number =>
        typeof value === 'object' && value !== null ? value.toNumber() : Number(value ?? 0);
      // Backlog: prefer the newer stats shape, fall back to the status hint.
      const backlogCount = response.stats
        ? asNumber(response.stats.approximateBacklogCount)
        : asNumber(response.taskQueueStatus?.backlogCountHint);
      const backlogAgeSeconds = asNumber(response.stats?.approximateBacklogAge?.seconds);
      return { taskQueue: this.taskQueue, pollers, backlogCount, backlogAgeSeconds };
    });
  }

  async describe(executionId: string): Promise<Record<string, unknown>> {
    return this.holder.withSelfHeal(async (client) => {
      const description = await client.workflow.getHandle(executionId).describe();
      // Pending activities: the "why is my run stuck" facts (attempts, last
      // failure, state) straight from the raw describe response.
      const rawPending = (description.raw as {
        pendingActivities?: {
          activityType?: { name?: string };
          attempt?: number;
          maximumAttempts?: number;
          state?: unknown;
          lastFailure?: { message?: string };
        }[];
      }).pendingActivities;
      const pendingActivities = (rawPending ?? []).map((activity) => ({
        type: activity.activityType?.name,
        attempt: activity.attempt,
        maximumAttempts: activity.maximumAttempts,
        state: String(activity.state ?? ''),
        lastFailure: activity.lastFailure?.message,
      }));
      return {
        executionId,
        runId: description.runId,
        workflowType: description.type,
        status: description.status.name,
        startTime: description.startTime?.toISOString(),
        closeTime: description.closeTime?.toISOString(),
        taskQueue: description.taskQueue,
        historyLength: description.historyLength,
        parentExecutionId: description.parentExecution?.workflowId,
        pendingActivities,
      };
    });
  }
}
