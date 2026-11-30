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
 * The ExecutionPort: start, signal, cancel and query a
 * durable run. Temporal is deliberately not abstracted away; this port
 * exists so deployments can point at a different Temporal cluster, not
 * at a different engine.
 */
export type WorkflowType = 'helixWorkflow' | 'helixApiWorkflow';

export function isMetisWorkflowType(type: string): type is WorkflowType {
  return type === 'helixWorkflow' || type === 'helixApiWorkflow';
}

/** Quote one data value for a Temporal Visibility expression. */
export const temporalVisibilityLiteral = (value: string): string => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

/** Older SQLite Visibility re-escapes these characters before comparison. */
export const temporalVisibilityPrefix = (value: string): string => {
  const stop = value.search(/["\\]/u);
  return stop < 0 ? value : value.slice(0, stop);
};

export type ExecutionStatusValue = 'running' | 'completed' | 'failed' | 'cancelled' | 'terminated';

export interface StartExecutionRequest {
  tenantId: string;
  workflowId: string;
  executionId: string;
  workflowType: WorkflowType;
  input?: Record<string, unknown>;
  /**
   * Treat the executionId as a deduplication key: a second start under it is
   * refused rather than run. For a caller that derives the id from something a
   * sender can repeat (a webhook delivery id), where the default of allowing a
   * duplicate once the first run has CLOSED is the retry that ships the order
   * twice. Callers minting a fresh UUID have nothing to deduplicate.
   */
  rejectDuplicate?: boolean;
}

/**
 * One workflow execution as Temporal's own visibility API reports it: the
 * view the Temporal Web UI shows, so a history list needs no Temporal UI.
 * The Temporal workflowId is the Metis executionId.
 */
export interface TemporalExecutionSummary {
  workflowId: string;
  runId: string;
  type: string;
  status: ExecutionStatusValue | 'continued_as_new' | 'timed_out' | 'paused' | 'unknown';
  startTime?: string;
  closeTime?: string;
  historyLength?: number;
  taskQueue?: string;
}

/** Observed steps of one native Temporal run, with only explicitly supported demo data. */
export interface NativeRunTrace {
  workflowId: string;
  runId: string;
  workflowType: string;
  status: string;
  steps: NativeRunStep[];
  truncated: boolean;
  info?: {
    taskQueue?: string;
    startTime?: string;
    closeTime?: string;
    historyLength?: number;
    parent?: { workflowId: string; runId: string };
    pendingActivities: NativePendingActivity[];
    pendingActivityCount: number;
  };
  /** Null when the greeting contract is recognized but its state is not yet readable. */
  greeting?: NativeGreetingConversation | null;
  /** Null means the supported approval could not be checked; absent means no pending approval. */
  nativeApproval?: NativeApproval | null;
}

export interface NativePendingActivity {
  id: string;
  type: string;
  state: 'scheduled' | 'started' | 'cancel_requested' | 'unknown';
  attempt?: number;
  maximumAttempts?: number;
}

export type NativeGreetingConversation =
  | { stage: 'awaiting_reply'; greeting: string }
  | { stage: 'completed'; greeting: string; reply: string; dialogue: string };

export type NativeGreetingReplyResult = 'submitted' | 'not_found' | 'not_waiting' | 'not_confirmed';

/** Only the allowlisted demo's review facts, never the native query payload. */
export interface NativeApproval {
  kind: 'model-lifecycle';
  model?: string;
  revision?: string;
  waitingSince?: string;
}

export type NativeApprovalDecision = 'approved' | 'rejected';
export type NativeApprovalResult = 'submitted' | 'not_found' | 'not_waiting' | 'unavailable';

export interface NativeRunStep {
  id: string;
  label: string;
  state: 'scheduled' | 'completed' | 'running' | 'waiting' | 'failed' | 'cancelled' | 'terminated' | 'unknown';
  kind?: 'workflow' | 'activity' | 'timer' | 'child' | 'signal' | 'update' | 'business';
  events?: NativeRunStepEvent[];
  attempt?: number;
}

export interface NativeRunStepEvent {
  id: string;
  at?: string;
  phase: 'recorded' | 'scheduled' | 'started' | 'accepted' | 'completed' | 'failed' | 'cancelled'
    | 'terminated' | 'timed_out' | 'continued_as_new';
}

export type NativeRunAction = 'cancel' | 'terminate';
export type NativeRunActionResult = 'accepted' | 'not_found' | 'not_running';

/** An exact Temporal target is not a Metis run or no longer accepts a stop. */
export class MetisRunTargetError extends Error {
  constructor(readonly reason: 'not_found' | 'not_running') {
    super(reason);
    this.name = 'MetisRunTargetError';
  }
}

/** The result of a synchronous api-workflow run: apiend's body + status. */
export interface ApiRunResult {
  executionId: string;
  status: 'completed' | 'failed';
  response?: unknown;
  statusCode?: number;
  /** True when the run did not finish within the wait budget. */
  timedOut?: boolean;
}

export interface ExecutionPort {
  /** The configured Temporal namespace, when this port uses Temporal. */
  readonly namespace?: string;
  /**
   * `alreadyStarted` is the answer to a `rejectDuplicate` start whose id is
   * already taken: not an error, the point. The run the caller wanted exists.
   */
  start(
    request: StartExecutionRequest,
  ): Promise<{ executionId: string; runId?: string; alreadyStarted?: boolean }>;
  /**
   * Start a synchronous api workflow (apiconfig -> ... -> apiend) and await its
   * response, bounded by waitMs. Optional: only Temporal-backed deployments and
   * the test fakes implement it.
   */
  startApiAndWait?(request: StartExecutionRequest, waitMs: number): Promise<ApiRunResult>;
  signal(executionId: string, signalName: string, payload?: Record<string, unknown>): Promise<void>;
  cancel(executionId: string, reason?: string, runId?: string): Promise<void>;
  queryStatus(executionId: string): Promise<ExecutionStatusValue>;
  describe(executionId: string): Promise<Record<string, unknown>>;
  /** List executions from Temporal's visibility API (the SDK/UI view).
   *  `query` is a Temporal visibility filter (e.g. `ExecutionStatus="Running"`). */
  list?(query?: { limit?: number; query?: string }): Promise<TemporalExecutionSummary[]>;
  /** A single Visibility page. The cursor is opaque and must be reused with the same query. */
  listPage?(options: { limit: number; query?: string; cursor?: string }): Promise<{
    items: TemporalExecutionSummary[];
    cursor?: string;
  }>;
  /** An exact, non-Metis run only. No generic inputs, results or signal payloads. */
  nativeRunTrace?(workflowId: string, runId: string): Promise<NativeRunTrace | undefined>;
  /** Submit a reply to the supported greeting demo, not an arbitrary update or signal. */
  replyToNativeGreeting?(workflowId: string, runId: string, reply: string): Promise<NativeGreetingReplyResult>;
  /** Read a known approval from a Visibility row without loading its history. */
  nativeApproval?(run: TemporalExecutionSummary): Promise<NativeApproval | null | undefined>;
  /** Map a decision to the known approval contract of the exact native run. */
  decideNativeApproval?(workflowId: string, runId: string, decision: NativeApprovalDecision): Promise<NativeApprovalResult>;
  /** Stop only the specified, non-Metis run. Never follow a workflow ID to its latest run. */
  nativeRunAction?(
    action: NativeRunAction, workflowId: string, runId: string, reason?: string,
  ): Promise<NativeRunActionResult>;
  /** Hard stop (Temporal terminate) - unlike cancel, the workflow gets no say. */
  terminate?(executionId: string, reason?: string, runId?: string): Promise<void>;
  /** Reset the execution to its first workflow task (re-run from the top). */
  reset?(executionId: string, reason?: string, runId?: string): Promise<{ runId: string }>;
  /** Visibility counts by execution status (mission control's headline row). */
  countByStatus?(): Promise<Record<string, number>>;
  /** Worker/queue health: the pollers currently polling the task queue,
   *  plus the approximate backlog (queued tasks predict stalls). */
  taskQueueHealth?(): Promise<{
    taskQueue: string;
    pollers: { identity: string; lastAccessTime?: string }[];
    backlogCount?: number;
    backlogAgeSeconds?: number;
  }>;
}
