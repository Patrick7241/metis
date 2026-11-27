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

import type { NativeRunStep, NativeRunStepEvent } from '@mindlynx/metis-ports';
import type { Client, WorkflowHandle } from '@temporalio/client';

export type HistoryEvent = NonNullable<Awaited<ReturnType<WorkflowHandle['fetchHistory']>>['events']>[number];

const MAX_EVENTS = 1000;
const PAGE_SIZE = 250;
const MAX_STEPS = 100;

/** Bound each snapshot: do not fetch a multi-megabyte run's entire history on each refresh. */
export async function readNativeRunHistory(
  client: Client,
  namespace: string,
  workflowId: string,
  runId: string,
): Promise<{ events: HistoryEvent[]; truncated: boolean }> {
  const events: HistoryEvent[] = [];
  let nextPageToken: Uint8Array | undefined;
  for (let page = 0; page < MAX_EVENTS / PAGE_SIZE; page++) {
    const response = await client.workflowService.getWorkflowExecutionHistory({
      namespace,
      execution: { workflowId, runId },
      maximumPageSize: PAGE_SIZE,
      nextPageToken,
    });
    const incoming = response.history?.events ?? [];
    const remaining = MAX_EVENTS - events.length;
    events.push(...incoming.slice(0, remaining));
    nextPageToken = response.nextPageToken ?? undefined;
    if (incoming.length > remaining) return { events, truncated: true };
    if (!nextPageToken?.length) return { events, truncated: false };
    if (events.length === MAX_EVENTS) break;
  }
  return { events, truncated: true };
}

/** UI order is chronology, not a reconstruction of branch/dependency edges. */
export function projectNativeRunSteps(events: readonly HistoryEvent[], workflowClosed = false): {
  steps: NativeRunStep[]; truncated: boolean;
} {
  const steps = new Map<string, NativeRunStep>();
  for (const event of events) {
    if (!event.eventId) continue;
    const step = initialStep(event);
    if (step) steps.set(step.id, step);
    else updateStep(steps, event);
  }
  if (workflowClosed) {
    for (const step of steps.values()) {
      if (step.state === 'scheduled' || step.state === 'running' || step.state === 'waiting') step.state = 'unknown';
    }
  }
  return { steps: Array.from(steps.values()).slice(0, MAX_STEPS), truncated: steps.size > MAX_STEPS };
}

function recorded(event: HistoryEvent, phase: NativeRunStepEvent['phase']): NativeRunStepEvent {
  const seconds = event.eventTime?.seconds;
  const nanos = event.eventTime?.nanos ?? 0;
  const time = seconds == null ? undefined : new Date(Number(seconds) * 1000 + Math.floor(nanos / 1_000_000));
  const id = String(event.eventId);
  if (time && Number.isFinite(time.getTime())) return { id, phase, at: time.toISOString() };
  return { id, phase };
}

function initialStep(event: HistoryEvent): NativeRunStep | undefined {
  const step = (kind: NativeRunStep['kind'], label: string, state: NativeRunStep['state'], phase: NativeRunStepEvent['phase']): NativeRunStep => ({
    id: String(event.eventId), kind, label, state, events: [recorded(event, phase)],
  });
  const activity = event.activityTaskScheduledEventAttributes;
  const child = event.startChildWorkflowExecutionInitiatedEventAttributes;
  const signal = event.workflowExecutionSignaledEventAttributes;
  const update = event.workflowExecutionUpdateAcceptedEventAttributes;
  if (event.workflowExecutionStartedEventAttributes) return step('workflow', 'Started', 'completed', 'started');
  if (activity) return step('activity', activity.activityType?.name ?? 'Activity', 'scheduled', 'scheduled');
  if (child) return step('child', child.workflowType?.name ?? 'Child workflow', 'scheduled', 'scheduled');
  if (event.timerStartedEventAttributes) return step('timer', 'Timer', 'waiting', 'started');
  if (signal) return step('signal', `Signal: ${signal.signalName ?? 'received'}`, 'completed', 'recorded');
  if (update) return step('update', `Update: ${update.acceptedRequest?.input?.name ?? 'accepted'}`, 'running', 'accepted');
  if (event.workflowExecutionCompletedEventAttributes) return step('workflow', 'Workflow completed', 'completed', 'completed');
  if (event.workflowExecutionContinuedAsNewEventAttributes) return step('workflow', 'Continued as new', 'completed', 'continued_as_new');
  if (event.workflowExecutionFailedEventAttributes) return step('workflow', 'Workflow failed', 'failed', 'failed');
  if (event.workflowExecutionTimedOutEventAttributes) return step('workflow', 'Workflow timed out', 'failed', 'timed_out');
  if (event.workflowExecutionCanceledEventAttributes) return step('workflow', 'Workflow cancelled', 'cancelled', 'cancelled');
  if (event.workflowExecutionTerminatedEventAttributes) return step('workflow', 'Workflow terminated', 'terminated', 'terminated');
  return undefined;
}

function updateStep(steps: Map<string, NativeRunStep>, event: HistoryEvent): void {
  const startedActivity = event.activityTaskStartedEventAttributes;
  const started = startedActivity?.scheduledEventId ?? event.childWorkflowExecutionStartedEventAttributes?.initiatedEventId;
  if (started != null) {
    const step = steps.get(String(started));
    if (!step) return;
    step.state = 'running';
    step.events?.push(recorded(event, 'started'));
    if (startedActivity?.attempt && startedActivity.attempt > 0) step.attempt = startedActivity.attempt;
    return;
  }

  const update = event.workflowExecutionUpdateCompletedEventAttributes;
  const completed = event.activityTaskCompletedEventAttributes?.scheduledEventId
    ?? event.childWorkflowExecutionCompletedEventAttributes?.initiatedEventId
    ?? event.timerFiredEventAttributes?.startedEventId
    ?? (update?.outcome?.success ? update.acceptedEventId : undefined);
  const failed = event.activityTaskFailedEventAttributes?.scheduledEventId
    ?? event.startChildWorkflowExecutionFailedEventAttributes?.initiatedEventId
    ?? event.childWorkflowExecutionFailedEventAttributes?.initiatedEventId
    ?? (update?.outcome?.failure ? update.acceptedEventId : undefined);
  const timedOut = event.activityTaskTimedOutEventAttributes?.scheduledEventId
    ?? event.childWorkflowExecutionTimedOutEventAttributes?.initiatedEventId;
  const cancelled = event.activityTaskCanceledEventAttributes?.scheduledEventId
    ?? event.childWorkflowExecutionCanceledEventAttributes?.initiatedEventId
    ?? event.timerCanceledEventAttributes?.startedEventId;
  const terminated = event.childWorkflowExecutionTerminatedEventAttributes?.initiatedEventId;
  const id = completed ?? failed ?? timedOut ?? cancelled ?? terminated;
  if (id == null) return;
  const step = steps.get(String(id));
  if (!step) return;
  if (completed != null) step.state = 'completed';
  else if (failed != null || timedOut != null) step.state = 'failed';
  else if (cancelled != null) step.state = 'cancelled';
  else step.state = 'terminated';
  step.events?.push(recorded(event, timedOut != null ? 'timed_out' : step.state));
}

/** Only expose two known business states from the local demo's query, never its result data. */
export async function readModelLifecycleStep(
  description: { type: string; taskQueue: string; status: { name: string } },
  readStatus: () => Promise<unknown>,
): Promise<NativeRunStep | undefined> {
  if (description.type !== 'ModelLifecycle' || description.taskQueue !== 'model-lifecycle-demo' || description.status.name !== 'RUNNING') {
    return undefined;
  }
  const state = await readStatus();
  if (!state || typeof state !== 'object' || !('stage' in state)) return undefined;
  if (state.stage === 'awaiting_approval') {
    return { id: 'business-approval', label: 'Waiting for approval', state: 'waiting', kind: 'business' };
  }
  if (state.stage === 'awaiting_offline_confirmation') {
    return { id: 'business-offline', label: 'Waiting for retirement confirmation', state: 'waiting', kind: 'business' };
  }
  return undefined;
}