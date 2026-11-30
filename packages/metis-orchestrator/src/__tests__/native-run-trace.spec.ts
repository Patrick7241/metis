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

import { describe, expect, it, vi } from 'vitest';
import { WorkflowNotFoundError, type Client } from '@temporalio/client';
import { modelLifecycleState } from '../native-model-approval.js';
import { projectNativeRunSteps, readNativeRunHistory, type HistoryEvent } from '../native-run-trace.js';
import { TemporalExecutionAdapter } from '../temporal-execution-adapter.js';

type EventId = NonNullable<HistoryEvent['eventId']>;
const id = (value: number) => ({ low: value, high: 0, unsigned: false, toString: () => String(value) }) as EventId;

describe('native run history', () => {
  it('shows activity, timer, child and signal metadata, not internal tasks or payloads', () => {
    const result = projectNativeRunSteps([
      { eventId: id(1), workflowExecutionStartedEventAttributes: { input: { payloads: [{ data: Uint8Array.of(1) }] } } },
      { eventId: id(2), workflowTaskScheduledEventAttributes: {} },
      { eventId: id(3), activityTaskScheduledEventAttributes: { activityType: { name: 'check_model' } } },
      { eventId: id(4), activityTaskCompletedEventAttributes: { scheduledEventId: id(3), result: { payloads: [{ data: Uint8Array.of(2) }] } } },
      { eventId: id(5), workflowExecutionSignaledEventAttributes: { signalName: 'approve' } },
      { eventId: id(6), startChildWorkflowExecutionInitiatedEventAttributes: { workflowType: { name: 'Canary' } } },
      { eventId: id(7), childWorkflowExecutionFailedEventAttributes: { initiatedEventId: id(6), failure: { message: 'not returned' } } },
      { eventId: id(8), timerStartedEventAttributes: {} },
    ]);
    expect(result).toEqual({
      steps: [
        { id: '1', label: 'Started', state: 'completed', kind: 'workflow', events: [{ id: '1', phase: 'started' }] },
        { id: '3', label: 'check_model', state: 'completed', kind: 'activity', events: [{ id: '3', phase: 'scheduled' }, { id: '4', phase: 'completed' }] },
        { id: '5', label: 'Signal: approve', state: 'completed', kind: 'signal', events: [{ id: '5', phase: 'recorded' }] },
        { id: '6', label: 'Canary', state: 'failed', kind: 'child', events: [{ id: '6', phase: 'scheduled' }, { id: '7', phase: 'failed' }] },
        { id: '8', label: 'Timer', state: 'waiting', kind: 'timer', events: [{ id: '8', phase: 'started' }] },
      ],
      truncated: false,
    });
  });

  it('retains closing outcomes and explicitly marks a capped canvas', () => {
    expect(projectNativeRunSteps([
      { eventId: id(1), timerStartedEventAttributes: {} },
      { eventId: id(2), timerCanceledEventAttributes: { startedEventId: id(1) } },
      { eventId: id(3), workflowExecutionContinuedAsNewEventAttributes: {} },
    ]).steps).toMatchObject([
      { id: '1', label: 'Timer', state: 'cancelled' },
      { id: '3', label: 'Continued as new', state: 'completed' },
    ]);
    const result = projectNativeRunSteps(Array.from({ length: 101 }, (_, i) => ({
      eventId: id(i + 1), timerStartedEventAttributes: {},
    })));
    expect(result).toMatchObject({ truncated: true });
    expect(result.steps).toHaveLength(100);
  });

  it('shows known times, attempts and timeout without mislabelling an unstarted activity', () => {
    const eventTime = { seconds: id(1700000000), nanos: 123456789 };
    const scheduled = { eventId: id(1), eventTime, activityTaskScheduledEventAttributes: { activityType: { name: 'validate' } } };
    const started = { eventId: id(2), activityTaskStartedEventAttributes: { scheduledEventId: id(1), attempt: 2 } };
    const timedOut = { eventId: id(3), activityTaskTimedOutEventAttributes: { scheduledEventId: id(1) } };
    expect(projectNativeRunSteps([scheduled]).steps[0]).toMatchObject({
      state: 'scheduled', events: [{ phase: 'scheduled', at: '2023-11-14T22:13:20.123Z' }],
    });
    expect(projectNativeRunSteps([scheduled, started]).steps[0]).toMatchObject({ state: 'running', attempt: 2 });
    expect(projectNativeRunSteps([scheduled, started, timedOut]).steps[0]).toMatchObject({
      state: 'failed', events: [{ phase: 'scheduled' }, { phase: 'started' }, { phase: 'timed_out' }],
    });
    expect(projectNativeRunSteps([scheduled], true).steps[0]).toMatchObject({ state: 'unknown' });
  });

  it('pairs Update events without returning the update arguments or outcome payloads', () => {
    const update = {
      eventId: id(9),
      workflowExecutionUpdateAcceptedEventAttributes: { acceptedRequest: { input: { name: 'submit_reply', args: { payloads: [{ data: Uint8Array.of(51) }] } } } },
    };
    const failed = {
      eventId: id(10),
      workflowExecutionUpdateCompletedEventAttributes: { acceptedEventId: id(9), outcome: { failure: { message: 'private' } } },
    };
    expect(projectNativeRunSteps([update, failed]).steps).toEqual([{
      id: '9', kind: 'update', label: 'Update: submit_reply', state: 'failed',
      events: [{ id: '9', phase: 'accepted' }, { id: '10', phase: 'failed' }],
    }]);
  });

  it('follows page tokens within a fixed budget and always requests the same run', async () => {
    const nextPageToken = Uint8Array.of(1);
    const call = vi.fn(async () => ({ history: { events: [] }, nextPageToken }));
    const client = { workflowService: { getWorkflowExecutionHistory: call } } as unknown as Client;
    expect(await readNativeRunHistory(client, 'default', 'demo', 'run-a')).toEqual({ events: [], truncated: true });
    expect(call).toHaveBeenCalledTimes(4);
    expect(call).toHaveBeenLastCalledWith({
      namespace: 'default', execution: { workflowId: 'demo', runId: 'run-a' }, maximumPageSize: 250, nextPageToken,
    });
  });
});

describe('local ModelLifecycle status', () => {
  const workflowId = 'demo';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const model = { type: 'ModelLifecycle', taskQueue: 'model-lifecycle-demo', status: { name: 'RUNNING' }, runId };
  const visibilityRow = { ...model, workflowId, status: 'running' as const };
  const waiting = {
    stage: 'awaiting_approval', model: ' demo ', revision: 'v2', details: 'not returned',
    history: [{ stage: 'awaiting_approval', at: '2026-11-27T06:32:00+00:00', message: 'not returned' }],
  };

  function adapterFor(description = model) {
    const query = vi.fn<() => Promise<unknown>>().mockResolvedValue(waiting);
    const signal = vi.fn(async () => undefined);
    const getHandle = vi.fn(() => ({ describe: async () => description, query, signal }));
    const client = {
      connection: { withDeadline: (_deadline: number, call: () => Promise<unknown>) => call() },
      workflow: { getHandle, options: { namespace: 'test-ns' } },
    } as unknown as Client;
    return { adapter: new TemporalExecutionAdapter({ client }), query, signal, getHandle };
  }

  it('projects only display facts from the explicit approval stage', () => {
    expect(modelLifecycleState(waiting)).toEqual({
      step: { id: 'business-approval', label: 'Waiting for approval', state: 'waiting', kind: 'business' },
      approval: { kind: 'model-lifecycle', model: 'demo', revision: 'v2', waitingSince: '2026-11-27T06:32:00.000Z' },
    });
    expect(modelLifecycleState({ stage: 'awaiting_offline_confirmation' })).toMatchObject({ step: { id: 'business-offline' } });
    expect(modelLifecycleState({ stage: 'validating' })).toEqual({});
    expect(modelLifecycleState({ stage: 'unexpected' })).toBeNull();
  });

  it('queries only a known, running visibility row and distinguishes query failure from progression', async () => {
    const { adapter, query, getHandle } = adapterFor();
    expect(await adapter.nativeApproval({ ...visibilityRow, type: 'Other' })).toBeUndefined();
    expect(await adapter.nativeApproval({ ...visibilityRow, taskQueue: 'Other' })).toBeUndefined();
    expect(await adapter.nativeApproval({ ...visibilityRow, status: 'completed' })).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
    expect(await adapter.nativeApproval(visibilityRow)).toEqual(modelLifecycleState(waiting)?.approval);
    expect(getHandle).toHaveBeenLastCalledWith(workflowId, runId);
    query.mockRejectedValueOnce(new Error('no worker')).mockResolvedValueOnce({ stage: 'canary_testing' });
    expect(await adapter.nativeApproval(visibilityRow)).toBeNull();
    expect(await adapter.nativeApproval(visibilityRow)).toBeUndefined();
  });

  it.each([['approved', 'approve'], ['rejected', 'reject']] as const)('sends %s as a parameterless signal on the exact run', async (decision, signalName) => {
    const { adapter, getHandle, signal } = adapterFor();
    expect(await adapter.decideNativeApproval(workflowId, runId, decision)).toBe('submitted');
    expect(getHandle.mock.calls).toEqual([[workflowId, runId]]);
    expect(signal.mock.calls).toEqual([[signalName]]);
  });

  it('does not signal a different, unsupported, closed, advanced, or unreadable run', async () => {
    for (const description of [{ ...model, runId: 'newer' }, { ...model, type: 'Other' }, { ...model, taskQueue: 'Other' }]) {
      const { adapter, query, signal } = adapterFor(description);
      expect(await adapter.decideNativeApproval(workflowId, runId, 'approved')).toBe('not_found');
      expect(query).not.toHaveBeenCalled();
      expect(signal).not.toHaveBeenCalled();
    }
    const closed = adapterFor({ ...model, status: { name: 'COMPLETED' } });
    expect(await closed.adapter.decideNativeApproval(workflowId, runId, 'approved')).toBe('not_waiting');
    expect(closed.signal).not.toHaveBeenCalled();
    const { adapter, query, signal } = adapterFor();
    query.mockResolvedValueOnce({ stage: 'awaiting_offline_confirmation' }).mockRejectedValueOnce(new Error('no worker'));
    expect(await adapter.decideNativeApproval(workflowId, runId, 'approved')).toBe('not_waiting');
    expect(await adapter.decideNativeApproval(workflowId, runId, 'approved')).toBe('unavailable');
    expect(signal).not.toHaveBeenCalled();
  });
});

describe('native run controls', () => {
  const workflowId = 'demo';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const open = { runId, type: 'ModelLifecycle', status: { name: 'RUNNING' } };

  function adapterForRun(description = open) {
    const describeRun = vi.fn(async () => description);
    const cancel = vi.fn(async () => undefined);
    const terminate = vi.fn(async () => undefined);
    const getHandle = vi.fn(() => ({ describe: describeRun, cancel, terminate }));
    const client = {
      connection: { withDeadline: (_deadline: number, call: () => Promise<unknown>) => call() },
      workflow: { getHandle, options: { namespace: 'test-ns' } },
    } as unknown as Client;
    return { adapter: new TemporalExecutionAdapter({ client }), describeRun, getHandle, cancel, terminate };
  }

  it('uses Temporal cancellation and termination only on the pinned handle', async () => {
    const { adapter, getHandle, cancel, terminate } = adapterForRun();
    expect(await adapter.nativeRunAction('cancel', workflowId, runId)).toBe('accepted');
    expect(await adapter.nativeRunAction('terminate', workflowId, runId, 'testing')).toBe('accepted');
    expect(getHandle.mock.calls).toEqual([[workflowId, runId], [workflowId, runId]]);
    expect(cancel.mock.calls).toEqual([[]]);
    expect(terminate.mock.calls).toEqual([['testing']]);
  });

  it.each([
    ['not_found', { ...open, type: 'helixWorkflow' }],
    ['not_found', { ...open, type: 'helixApiWorkflow' }],
    ['not_found', { ...open, runId: 'unexpected-run' }],
    ['not_running', { ...open, status: { name: 'CONTINUED_AS_NEW' } }],
  ] as const)('returns %s instead of stopping an ineligible run (%j)', async (result, description) => {
    const { adapter, terminate } = adapterForRun(description);
    expect(await adapter.nativeRunAction('terminate', workflowId, runId)).toBe(result);
    expect(terminate).not.toHaveBeenCalled();
  });

  it('does not fall back to a newer run if the exact stop request races closure', async () => {
    const { adapter, getHandle, terminate } = adapterForRun();
    terminate.mockRejectedValueOnce(new WorkflowNotFoundError('gone', workflowId, runId));
    expect(await adapter.nativeRunAction('terminate', workflowId, runId)).toBe('not_found');
    expect(getHandle.mock.calls).toEqual([[workflowId, runId]]);
  });
});