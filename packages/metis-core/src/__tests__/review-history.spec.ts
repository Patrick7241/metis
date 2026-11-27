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
import { describe, expect, it } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import { DataGateway, SqliteAdapter, WorkflowStore, registerWorkflowTables } from '@mindlynx/metis-data-gateway';
import { SingleTenantIdentity } from '@mindlynx/metis-ports';
import { buildCoreServer } from '../server.js';

const HISTORY = '/api/reviews/history';
const AT = '2026-10-20T10:00:00.000Z';

type GetHistory = (path?: string, authenticated?: boolean) => Promise<LightMyRequestResponse>;

async function withHistory(check: (store: WorkflowStore, get: GetHistory) => Promise<void>) {
  const gateway = new DataGateway(new SqliteAdapter(':memory:'));
  registerWorkflowTables(gateway);
  const store = new WorkflowStore(gateway);
  const identity = await SingleTenantIdentity.create('t1', [{ userId: 'reader', secret: 'pw', role: 'viewer' }]);
  const app = buildCoreServer({ identity, store });
  try {
    const { token } = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { userId: 'reader', secret: 'pw' } })).json();
    await check(store, (path = '', authenticated = true) => app.inject({
      url: `${HISTORY}${path}`,
      headers: authenticated ? { authorization: `Bearer ${token}` } : {},
    }));
  } finally {
    await app.close();
  }
}

function seedRun(store: WorkflowStore, executionId: string, tenantId = 't1', startTime = AT, status = 'completed') {
  return store.writeExecutionMeta({ executionId, tenantId, workflowId: 'wf', startTime, status });
}

function complete(store: WorkflowStore, executionId: string, output: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  return store.appendExecutionLog({
    tenantId: 't1', executionId, sequence: 12, nodeId: 'gate', nodeType: 'approval',
    event: 'workflow.node.completed', at: AT, output: { at: AT, ...output }, ...overrides,
  });
}

describe('approval history', () => {
  it('reports settled verdicts from running and archived runs with actor, time, title and reason', () => withHistory(async (store, get) => {
    await store.putWorkflowVersion({ tenantId: 't1', workflowId: 'wf', version: 1, changeset: 0, status: 'published', name: 'Refunds', type: 'workflow', definition: {} });
    await seedRun(store, 'archived');
    await store.appendExecutionLog({
      tenantId: 't1', executionId: 'archived', sequence: 10, nodeId: 'gate', event: 'workflow.node.waiting',
      details: { kind: 'approval', title: 'Refund for order 9', fields: [{ label: 'Private payload', value: 'not projected' }] },
    });
    await complete(store, 'archived', { decision: 'approved', approver: 'wrong attempt' });
    await complete(store, 'archived', { decision: 'approved', approver: 'pat', reason: 'Invoice checked' }, { activityAttempt: 2 });
    await complete(store, 'archived', { decision: 'approved', approver: 'not an approval step' }, { sequence: 30, nodeType: 'code' });
    await seedRun(store, 'running', 't1', AT, 'running');
    await complete(store, 'running', { decision: 'rejected', approver: 'sam', reason: 'Duplicate request', at: '2026-10-21T11:00:00.000Z' });
    await complete(store, 'running', { decision: 'rejected', expired: true }, { nodeId: 'gate-2', sequence: 42 });
    const response = await get();
    expect(response.statusCode).toBe(200);
    const { items } = response.json();
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ executionId: 'running', decision: 'rejected', actor: 'sam', reason: 'Duplicate request', at: '2026-10-21T11:00:00.000Z' });
    expect(items).toContainEqual({ executionId: 'archived', nodeId: 'gate', sequence: 12, title: 'Refund for order 9', workflowName: 'Refunds', decision: 'approved', actor: 'pat', reason: 'Invoice checked', at: AT, expired: false });
    expect(items).toContainEqual({ executionId: 'running', nodeId: 'gate-2', workflowName: 'Refunds', sequence: 42, decision: 'rejected', at: AT, expired: true });
  }));

  it('does not report refusals or expose other tenants’ runs', () => withHistory(async (store, get) => {
    await seedRun(store, 'refused', 't1', AT, 'running');
    await store.appendExecutionLog({
      tenantId: 't1', executionId: 'refused', sequence: 10, nodeId: 'gate', event: 'workflow.node.waiting',
      details: { kind: 'approval', refused: 'Deciding this needs the admin role.' },
    });
    await seedRun(store, 'someone-elses', 't2');
    await complete(store, 'someone-elses', { decision: 'approved', approver: 'admin' }, { tenantId: 't2' });
    expect((await get()).json()).toEqual({ items: [] });
    expect((await get('?executionId=someone-elses')).statusCode).toBe(404);
    expect((await get('', false)).statusCode).toBe(401);
  }));

  it('paginates earlier runs and can access a decision on one by run ID', () => withHistory(async (store, get) => {
    await seedRun(store, 'old', 't1', '2026-10-01T10:00:00.000Z');
    await complete(store, 'old', { decision: 'approved', approver: 'pat' });
    for (let i = 0; i < 25; i++) await seedRun(store, `new-${i}`);
    const first = (await get()).json();
    expect(first.items).toEqual([]);
    expect(first.cursor).toEqual(expect.any(String));
    const second = (await get(`?cursor=${first.cursor}`)).json();
    expect(second.items).toMatchObject([{ executionId: 'old', decision: 'approved' }]);
    expect(second.cursor).toBeUndefined();
    expect((await get('?executionId=old')).json()).toEqual(second);
    expect((await get('?cursor=bad')).statusCode).toBe(400);
  }));
});