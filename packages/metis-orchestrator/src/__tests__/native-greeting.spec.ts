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
import { expect, it, vi } from 'vitest';
import type { Client } from '@temporalio/client';
import { localizeGreetingSteps, readNativeGreeting } from '../native-greeting.js';
import { TemporalExecutionAdapter } from '../temporal-execution-adapter.js';

const description = { type: 'GreetingApproval', taskQueue: 'metis-native-greeting-demo', status: { name: 'RUNNING' } };
const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';

it('only shows the scoped greeting workflow state, not other fields or workflows', async () => {
  const readStatus = vi.fn(async () => ({ stage: 'awaiting_reply', greeting: '你好', privateData: 3 }));
  const readResult = vi.fn();
  expect(await readNativeGreeting({ ...description, taskQueue: 'other' }, readStatus, readResult)).toBeUndefined();
  expect(readStatus).not.toHaveBeenCalled();
  const greeting = await readNativeGreeting(description, readStatus, readResult);
  expect(greeting).toEqual({ stage: 'awaiting_reply', greeting: '你好' });
  expect(readResult).not.toHaveBeenCalled();
  const steps = localizeGreetingSteps([{ id: '1', label: 'Started', state: 'completed' }], greeting);
  expect(steps.map((step) => step.label)).toEqual(['开始', '等待人工审批回复']);
});

it('keeps the reply node selection key and uses actual Temporal Update events once submitted', () => {
  const events = [{ id: '14', phase: 'accepted' }, { id: '15', phase: 'completed' }] as const;
  const steps = localizeGreetingSteps([
    { id: '14', label: 'Update: submit_reply', kind: 'update', state: 'completed', events: [...events] },
    { id: '16', label: 'Workflow completed', kind: 'workflow', state: 'completed' },
  ], { stage: 'awaiting_reply', greeting: '你好' });
  expect(steps).toMatchObject([
    { id: 'greeting-reply', label: '收到审批回复', state: 'completed', events },
    { id: '16', label: '流程结束' },
  ]);
});

it('shows only the validated final conversation from the workflow result', async () => {
  const completed = { ...description, status: { name: 'COMPLETED' } };
  const dialogue = '流程：你好\n审批回复：你好，我同意。';
  const result = { greeting: '你好', reply: '你好，我同意。', dialogue };
  const readStatus = vi.fn();
  expect(await readNativeGreeting(completed, readStatus, async () => ({ ...result, other: 2 })))
    .toEqual({ ...result, stage: 'completed' });
  expect(await readNativeGreeting(completed, readStatus, async () => ({ ...result, dialogue: 'unexpected' })))
    .toBeUndefined();
  expect(readStatus).not.toHaveBeenCalled();
});

it('calls only the fixed Temporal Update on the exact greeting run', async () => {
  const describe = vi.fn().mockResolvedValue({ ...description, runId });
  const executeUpdate = vi.fn().mockResolvedValue(undefined);
  const getHandle = vi.fn(() => ({ describe, executeUpdate }));
  const client = {
    workflow: { options: { namespace: 'test-ns' }, getHandle },
    connection: { withDeadline: (_deadline: number, call: () => Promise<unknown>) => call() },
  } as unknown as Client;
  const adapter = new TemporalExecutionAdapter({ client });
  expect(await adapter.replyToNativeGreeting('greeting', runId, '你好')).toBe('submitted');
  expect(getHandle.mock.calls).toEqual([['greeting', runId]]);
  expect(executeUpdate.mock.calls).toEqual([['submit_reply', { args: ['你好'] }]]);
  describe.mockResolvedValueOnce({ ...description, runId: 'different' });
  expect(await adapter.replyToNativeGreeting('greeting', runId, '你好')).toBe('not_found');
  describe.mockResolvedValueOnce({ ...description, runId, status: { name: 'COMPLETED' } });
  expect(await adapter.replyToNativeGreeting('greeting', runId, '你好')).toBe('not_waiting');
  expect(executeUpdate).toHaveBeenCalledTimes(1);
});