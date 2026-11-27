/*
 * Copyright 2026 Seillen Ltd
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Client } from '@temporalio/client';
import { readVisibilityPage } from '../temporal-visibility.js';
import { TemporalExecutionAdapter } from '../temporal-execution-adapter.js';

describe('Temporal Visibility adapter', () => {
  it('keeps cursors opaque and returns metadata without memo and search-attribute payloads', async () => {
    const token = Buffer.from([255, 3, 248, 0]);
    const entries = [{
      execution: { workflowId: 'external', runId: 'run-id' },
      type: { name: 'ReviewModel' },
      status: 6,
      taskQueue: 'native',
      startTime: { seconds: 1795743600, nanos: 125_000_000 },
      historyLength: 20,
      memo: { fields: { note: 'not part of list output' } },
      searchAttributes: { indexedFields: { custom: 'not part of list output' } },
    }, { execution: { workflowId: 'invalid' }, status: 1 }, { execution: { workflowId: 'future', runId: '2' }, status: 42 }];
    const list = vi.fn().mockResolvedValueOnce({ executions: entries, nextPageToken: token }).mockResolvedValue({ executions: [] });
    const client = {
      connection: { withDeadline: (_deadline: number, load: () => unknown) => load() },
      workflowService: { listWorkflowExecutions: list },
    } as unknown as Client;
    const first = await readVisibilityPage(client, 'site', { limit: 20, query: 'ExecutionStatus="ContinuedAsNew"' });
    expect(first).toEqual({
      items: [{ workflowId: 'external', runId: 'run-id', type: 'ReviewModel', status: 'continued_as_new',
        taskQueue: 'native', startTime: new Date(1795743600125).toISOString(), historyLength: 20 },
      { workflowId: 'future', runId: '2', type: '', status: 'unknown' }],
      cursor: token.toString('base64url'),
    });
    await readVisibilityPage(client, 'site', { limit: 20, cursor: first.cursor });
    expect(list).toHaveBeenLastCalledWith({ namespace: 'site', pageSize: 20, query: undefined, nextPageToken: token });
  });
});

describe('Metis controls pin an exact run', () => {
  it('does not fall through to native or newer runs with the same workflow ID', async () => {
    const description = { runId: 'old', type: 'helixWorkflow', status: { name: 'RUNNING' } };
    const describe = vi.fn().mockResolvedValue(description);
    const signal = vi.fn().mockResolvedValue(undefined);
    const terminate = vi.fn().mockResolvedValue(undefined);
    const getHandle = vi.fn().mockReturnValue({ describe, signal, terminate });
    const reset = vi.fn().mockResolvedValue({ runId: 'new' });
    const adapter = new TemporalExecutionAdapter({ client: {
      workflow: { getHandle }, workflowService: { resetWorkflowExecution: reset },
    } as unknown as Client });
    await adapter.cancel('reused', 'test', 'old');
    expect(getHandle).toHaveBeenLastCalledWith('reused', 'old');
    expect(signal).toHaveBeenCalledWith('helixCancelSignal', { cancelledBy: 'api', reason: 'test' });
    describe.mockResolvedValueOnce({ ...description, status: { name: 'COMPLETED' } });
    await expect(adapter.terminate('reused', undefined, 'old')).rejects.toMatchObject({ reason: 'not_running' });
    expect(terminate).not.toHaveBeenCalled();
    describe.mockResolvedValueOnce({ ...description, type: 'External' });
    await expect(adapter.reset('reused', undefined, 'old')).rejects.toMatchObject({ reason: 'not_found' });
    expect(reset).not.toHaveBeenCalled();
    await expect(adapter.reset('reused', undefined, 'old')).resolves.toEqual({ runId: 'new' });
    expect(reset).toHaveBeenCalledWith(expect.objectContaining({ workflowExecution: { workflowId: 'reused', runId: 'old' } }));
  });
});