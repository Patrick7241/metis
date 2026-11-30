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
 * The action gate, swept rather than spot-checked.
 *
 * A route that changes something or causes one is meant to carry
 * requireAction('edit'); a signed-in session alone is not enough, because
 * `can()` answers 'view' true for every role, so "authenticated" and "may act"
 * are not the same sentence. This has now been the missing half of three
 * separate findings, so the test enumerates every route the server registers
 * and holds the ungated ones against a named list, instead of testing the one
 * route that was reported. A new ungated route fails here on the day it lands.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { SingleTenantIdentity, FakeExecutionPort, FakeCredentialPort, type NativeRunTrace, type ExecutionPort } from '@mindlynx/metis-ports';
import {
  DataGateway,
  AuditStore,
  SqliteAdapter,
  WorkflowStore,
  registerAuditTable,
  registerWorkflowTables,
} from '@mindlynx/metis-data-gateway';
import { buildCoreServer } from '../server.js';

const USERS = [
  { userId: 'ed', secret: 'pw', role: 'editor' as const },
  { userId: 'watcher', secret: 'pw', role: 'viewer' as const },
];

const login = async (app: FastifyInstance, userId: string) =>
  (
    (
      await app.inject({ method: 'POST', url: '/api/auth/login', payload: { userId, secret: 'pw' } })
    ).json() as { token: string }
  ).token;

/**
 * Routes that answer without an action gate ON PURPOSE. Reads a viewer is
 * meant to have, plus the sign-in and provider callbacks that are reached
 * before a session exists. Anything not on
 * this list must carry a gate.
 */
const UNGATED_BY_DESIGN = new Set([
  'POST /api/auth/login', //                     the sign-in itself
  'POST /api/auth/local-admin', //               explicit opt-in, direct loopback checks
  'GET /api/oauth/callback', //                  state-authed provider redirect
  'GET /api/account/callback', //                state-authed provider redirect, PKCE
  'GET /api/auth/me', //                         the caller's own session
  'POST /api/auth/logout', //                    ends the caller's own session; every role may
  'GET /api/entitlements',
  'GET /api/offers',
  'GET /api/node-catalogue',
  'GET /api/connectors',
  'GET /api/connectors/oauth-capable',
  'POST /api/workflows/validate', //             pure: validates a graph, stores nothing
  'GET /api/workflows',
  'GET /api/workflows/:workflowId',
  'GET /api/workflows/:workflowId/versions',
  'GET /api/executions',
  'GET /api/executions/:id',
  'GET /api/executions/archive',
  'GET /api/executions/temporal',
  'GET /api/executions/:id/insight',
  'GET /api/executions/:id/status',
  'GET /api/executions/:id/describe',
  'GET /api/connections', //                     list; the single read is gated (it holds material)
  'GET /api/operate/summary',
  'GET /api/operate/schedules',
  'GET /api/audit/:entityType/:entityId',
]);

function freshStore(): WorkflowStore {
  const gateway = new DataGateway(
    new SqliteAdapter(join(mkdtempSync(join(tmpdir(), 'metis-guards-')), 'a.db')),
  );
  registerWorkflowTables(gateway);
  return new WorkflowStore(gateway);
}

const apiDefinition = {
  nodes: [
    { id: 'start', type: 'apiconfig', data: { config: { path: 'orders', method: 'POST' } } },
    { id: 'end', type: 'apiend', data: { config: { responseType: 'sourcedata' } } },
  ],
  edges: [{ source: 'start', target: 'end' }],
};

describe('every route carries an action gate unless it is named as ungated', () => {
  let app: FastifyInstance;
  const seen: { method: string; url: string; gated: boolean }[] = [];

  beforeAll(async () => {
    const store = freshStore();
    await store.putWorkflowVersion({
      tenantId: 't1',
      workflowId: 'wf-orders',
      version: 1,
      changeset: 0,
      status: 'published',
      name: 'api orders',
      type: 'api',
      definition: apiDefinition,
    } as never);
    const identity = await SingleTenantIdentity.create('t1', USERS);
    // Every optional surface wired on, so the sweep sees every route the
    // product can register rather than the subset a minimal build mounts.
    app = buildCoreServer({
      identity,
      store,
      executions: new FakeExecutionPort(),
      credentials: new FakeCredentialPort(),
      localAdminSecret: 'route-sweep-only',
    });
    // Routes inside the authed scope register during ready(), so a hook added
    // here still sees them; the three registered eagerly are the public ones.
    app.addHook('onRoute', (route) => {
      for (const method of [route.method].flat()) {
        seen.push({
          method: String(method),
          url: route.url,
          gated: Boolean(route.preHandler),
        });
      }
    });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('registered enough routes for the sweep to mean anything', () => {
    expect(seen.length).toBeGreaterThan(20);
  });

  it('has no ungated route that is not on the named list', () => {
    const ungated = seen
      .filter((route) => !route.gated && route.method !== 'HEAD' && route.method !== 'OPTIONS')
      .map((route) => `${route.method} ${route.url}`)
      .filter((name) => !UNGATED_BY_DESIGN.has(name))
      .sort();
    expect(ungated).toEqual([]);
  });
});

describe('POST /api/apiworkflow/* runs a published workflow', () => {
  let app: FastifyInstance;
  let executions: FakeExecutionPort;
  let ran: number;
  let editor: string;
  let viewer: string;

  beforeAll(async () => {
    const store = freshStore();
    await store.putWorkflowVersion({
      tenantId: 't1',
      workflowId: 'wf-orders',
      version: 1,
      changeset: 0,
      status: 'published',
      name: 'api orders',
      type: 'api',
      definition: apiDefinition,
    } as never);
    executions = new FakeExecutionPort();
    ran = 0;
    executions.apiRunner = () => {
      ran += 1;
      return Promise.resolve({ executionId: 'e', status: 'completed', response: { ok: 1 }, statusCode: 200 });
    };
    const identity = await SingleTenantIdentity.create('t1', USERS);
    app = buildCoreServer({ identity, store, executions });
    await app.ready();
    editor = await login(app, 'ed');
    viewer = await login(app, 'watcher');
  });

  afterAll(async () => {
    await app?.close();
  });

  const call = (token?: string) =>
    app.inject({
      method: 'POST',
      url: '/api/apiworkflow/orders',
      payload: { a: 1 },
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    });

  it('refuses a viewer, and does not run the graph on the way to saying so', async () => {
    const before = ran;
    const response = await call(viewer);
    expect(response.statusCode).toBe(403);
    expect(ran).toBe(before);
  });

  it('refuses an unauthenticated caller', async () => {
    expect((await call()).statusCode).toBe(401);
  });

  it('still runs for an editor', async () => {
    const response = await call(editor);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: 1 });
  });
});

describe('native Temporal run management', () => {
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const trace: NativeRunTrace = {
    workflowId: 'native-demo', runId, workflowType: 'ModelLifecycle', status: 'RUNNING',
    steps: [{ id: '1', label: 'Started', state: 'completed' }], truncated: false,
  };
  const nativeRunTrace = vi.fn(async (id: string, run: string) =>
    id === trace.workflowId && run === runId ? trace : undefined);
  const nativeRunAction = vi.fn<NonNullable<ExecutionPort['nativeRunAction']>>().mockResolvedValue('accepted');
  const replyToNativeGreeting = vi.fn<NonNullable<ExecutionPort['replyToNativeGreeting']>>().mockResolvedValue('submitted');
  const nativeApproval = vi.fn<NonNullable<ExecutionPort['nativeApproval']>>().mockResolvedValue({ kind: 'model-lifecycle', model: 'demo' });
  const decideNativeApproval = vi.fn<NonNullable<ExecutionPort['decideNativeApproval']>>().mockResolvedValue('submitted');
  let app: FastifyInstance;
  let admin: string;
  let viewer: string;
  let editor: string;
  let audit: AuditStore;

  beforeAll(async () => {
    const identity = await SingleTenantIdentity.create('t1', [
      ...USERS, { userId: 'owner', secret: 'pw', role: 'admin' },
    ]);
    const executions = Object.assign(new FakeExecutionPort(), {
      namespace: 'native-test',
      nativeRunTrace,
      nativeRunAction,
      replyToNativeGreeting,
      nativeApproval,
      decideNativeApproval,
      list: async () => [
        { workflowId: trace.workflowId, runId, type: trace.workflowType, status: 'running' as const },
        { workflowId: 'metis-run', runId, type: 'helixWorkflow', status: 'completed' as const },
        { workflowId: 'closed-native-run', runId, type: trace.workflowType, status: 'continued_as_new' as const },
      ],
    });
    const gateway = new DataGateway(new SqliteAdapter(join(mkdtempSync(join(tmpdir(), 'metis-native-')), 'a.db')));
    registerWorkflowTables(gateway);
    registerAuditTable(gateway);
    const store = new WorkflowStore(gateway);
    await store.writeExecutionMeta({
      tenantId: 't1', executionId: 'metis-run', workflowId: 'wf-mine', status: 'completed',
      startTime: '2026-07-03T12:00:00.000Z',
    });
    audit = new AuditStore(gateway);
    app = buildCoreServer({ identity, store, executions, audit });
    admin = await login(app, 'owner');
    viewer = await login(app, 'watcher');
    editor = await login(app, 'ed');
  });

  afterAll(async () => { await app?.close(); });

  const headers = (token?: string) => token ? { authorization: `Bearer ${token}` } : {};
  const url = (id: string, run: string) => `/api/executions/temporal/${id}/${run}/trace`;
  const stop = (action: string, token?: string, id = trace.workflowId, run = runId) => app.inject({
    method: 'POST', url: `/api/executions/temporal/${id}/${run}/${action}`, headers: headers(token),
  });

  it('does not ask Temporal for history without admin access', async () => {
    nativeRunTrace.mockClear();
    expect((await app.inject({ url: url(trace.workflowId, runId) })).statusCode).toBe(401);
    expect((await app.inject({ url: url(trace.workflowId, runId), headers: headers(viewer) })).statusCode).toBe(403);
    expect(nativeRunTrace).not.toHaveBeenCalled();
  });

  it('returns the observed steps of the exact run without caching', async () => {
    const response = await app.inject({ url: url(trace.workflowId, runId), headers: headers(admin) });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ ...trace, namespace: 'native-test' });
    expect(nativeRunTrace).toHaveBeenLastCalledWith(trace.workflowId, runId);
    expect((await app.inject({ url: url(trace.workflowId, 'latest'), headers: headers(admin) })).statusCode).toBe(400);
    expect((await app.inject({ url: url('unknown-workflow', runId), headers: headers(admin) })).statusCode).toBe(404);
  });

  it('only offers native control to admins and does not offer to stop closed runs', async () => {
    const list = async (token: string) => (await app.inject({ url: '/api/executions/temporal', headers: headers(token) })).json().items;
    expect(await list(admin)).toMatchObject([
      { workflowId: trace.workflowId, nativeTraceAvailable: true, nativeActionsAvailable: true },
      { workflowId: 'metis-run', nativeTraceAvailable: false, nativeActionsAvailable: false },
      { workflowId: 'closed-native-run', nativeTraceAvailable: true, nativeActionsAvailable: false },
    ]);
    for (const row of await list(viewer)) {
      expect(row).toMatchObject({ nativeTraceAvailable: false, nativeActionsAvailable: false, metisActionsAvailable: false });
    }
  });

  it('does not forward unauthorized, invalid or Metis-owned requests to Temporal', async () => {
    nativeRunAction.mockClear();
    expect((await stop('terminate')).statusCode).toBe(401);
    expect((await stop('cancel', viewer)).statusCode).toBe(403);
    expect((await stop('terminate', editor)).statusCode).toBe(403);
    expect((await stop('reset', admin)).statusCode).toBe(400);
    expect((await stop('terminate', admin, trace.workflowId, 'latest')).statusCode).toBe(400);
    expect((await stop('terminate', admin, 'metis-run')).statusCode).toBe(404);
    expect(nativeRunAction).not.toHaveBeenCalled();
  });

  it('records who stopped which run and returns acceptance, not a final status', async () => {
    const accepted = await stop('cancel', admin);
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toEqual({ workflowId: trace.workflowId, runId, status: 'accepted' });
    expect(nativeRunAction).toHaveBeenLastCalledWith('cancel', trace.workflowId, runId, undefined);
    expect(await audit.list('t1', { action: 'native_execution.cancel_requested' })).toMatchObject([
      { actor: 'owner', entityId: trace.workflowId, detail: { runId } },
    ]);
  });

  it('distinguishes a missing run from an already-closed one', async () => {
    nativeRunAction.mockResolvedValueOnce('not_found').mockResolvedValueOnce('not_running');
    expect((await stop('terminate', admin)).statusCode).toBe(404);
    expect((await stop('terminate', admin)).statusCode).toBe(409);
    expect(await audit.list('t1', { action: 'native_execution.terminate_requested' })).toEqual([]);
  });

  const replyToGreeting = (token: string, reply: string, run = runId) => app.inject({
    method: 'POST', url: `/api/executions/temporal/greeting-demo/${run}/greeting-reply`,
    headers: headers(token), payload: { reply },
  });

  it('validates the admin, exact run and reply before forwarding the greeting update', async () => {
    replyToNativeGreeting.mockClear();
    expect((await replyToGreeting(viewer, '你好')).statusCode).toBe(403);
    expect((await replyToGreeting(admin, '你好', 'latest')).statusCode).toBe(400);
    expect((await replyToGreeting(admin, '  ')).statusCode).toBe(400);
    expect((await replyToGreeting(admin, '你'.repeat(501))).statusCode).toBe(400);
    expect(replyToNativeGreeting).not.toHaveBeenCalled();
    expect((await replyToGreeting(admin, '  你好，我同意。 ')).statusCode).toBe(200);
    expect(replyToNativeGreeting).toHaveBeenCalledWith('greeting-demo', runId, '你好，我同意。');
    const entries = await audit.list('t1', { action: 'native_execution.greeting_replied' });
    expect(entries).toMatchObject([{ actor: 'owner', entityId: 'greeting-demo' }]);
    expect(entries[0]?.detail).toEqual({ runId });
  });

  it('reports a no-longer-waiting run or an unconfirmed update without claiming it succeeded', async () => {
    replyToNativeGreeting.mockResolvedValueOnce('not_waiting').mockResolvedValueOnce('not_confirmed');
    expect((await replyToGreeting(admin, '你好')).statusCode).toBe(409);
    expect((await replyToGreeting(admin, '你好')).statusCode).toBe(504);
  });

  const decide = (token?: string, payload: object = { decision: 'approved' }, id = trace.workflowId, run = runId) => app.inject({
    method: 'POST', url: `/api/executions/temporal/${id}/${run}/approval-decision`, headers: headers(token), payload,
  });

  it('looks up native approval facts only on an admin’s opt-in list request', async () => {
    nativeApproval.mockClear();
    const list = (token: string, optIn: boolean) => app.inject({
      url: `/api/executions/temporal${optIn ? '?includeNativeApprovals=true' : ''}`, headers: headers(token),
    });
    expect((await list(admin, false)).json().items[0]).not.toHaveProperty('nativeApproval');
    expect((await list(editor, true)).json().items[0]).not.toHaveProperty('nativeApproval');
    expect(nativeApproval).not.toHaveBeenCalled();
    expect((await list(admin, true)).json().items[0]).toMatchObject({
      source: 'native', nativeApproval: { kind: 'model-lifecycle', model: 'demo' },
    });
    expect(nativeApproval.mock.calls).toEqual([[expect.objectContaining({ workflowId: trace.workflowId, runId })]]);
  });

  it('only forwards validated admin decisions to an exact, native run and audits the submission', async () => {
    decideNativeApproval.mockClear();
    expect((await decide()).statusCode).toBe(401);
    expect((await decide(editor)).statusCode).toBe(403);
    expect((await decide(admin, { decision: 'rejected', reason: '  ' })).statusCode).toBe(400);
    expect((await decide(admin, { decision: 'approved', signal: 'other' })).statusCode).toBe(400);
    expect((await decide(admin, { decision: 'approved' }, trace.workflowId, 'latest')).statusCode).toBe(400);
    expect((await decide(admin, { decision: 'approved' }, 'metis-run')).statusCode).toBe(404);
    expect(decideNativeApproval).not.toHaveBeenCalled();
    const response = await decide(admin, { decision: 'rejected', reason: '  Needs review  ' });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ workflowId: trace.workflowId, runId, status: 'submitted' });
    expect(decideNativeApproval).toHaveBeenCalledWith(trace.workflowId, runId, 'rejected');
    expect(await audit.list('t1', { action: 'native_execution.approval_submitted' })).toMatchObject([
      { actor: 'owner', entityId: trace.workflowId, detail: { runId, decision: 'rejected', reason: 'Needs review' } },
    ]);
  });

  it('does not acknowledge a missing, advanced, or unreadable approval as submitted', async () => {
    decideNativeApproval.mockResolvedValueOnce('not_found').mockResolvedValueOnce('not_waiting').mockResolvedValueOnce('unavailable');
    expect((await decide(admin)).statusCode).toBe(404);
    expect((await decide(admin)).statusCode).toBe(409);
    expect((await decide(admin)).statusCode).toBe(503);
  });
});
