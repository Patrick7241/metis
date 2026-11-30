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

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { ExecutionPort, Session } from '@mindlynx/metis-ports';
import { requireAction } from './auth-gate.js';

const nativeRunParams = z.object({ workflowId: z.string().min(1).max(1000), runId: z.string().uuid() });
const nativeRunActionParams = nativeRunParams.extend({ action: z.enum(['cancel', 'terminate']) });
const nativeRunActionBody = z.object({ reason: z.string().max(1000).optional() });
const nativeGreetingBody = z.object({ reply: z.string().trim().min(1).max(500) });
const nativeApprovalBody = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().max(1000).default(''),
}).strict().refine(({ decision, reason }) => decision !== 'rejected' || reason.length > 0);

interface NativeExecutionRouteDeps {
  executions: ExecutionPort;
  owns(session: Session, workflowId: string): Promise<boolean>;
  trail(session: Session, action: string, workflowId: string, detail: Record<string, unknown>): Promise<unknown> | undefined;
}

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'execution not found' });

export function registerNativeExecutionRoutes(app: FastifyInstance, { executions, owns, trail }: NativeExecutionRouteDeps): void {
  // Native runs do not have a tenant-owned Metis definition. Restrict this
  // namespace-wide inspection to admins and pin it to a single Temporal run.
  app.get(
    '/api/executions/temporal/:workflowId/:runId/trace',
    { preHandler: requireAction('admin') },
    async (request, reply) => {
      const parsed = nativeRunParams.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid native run identifiers' });
      const { workflowId, runId } = parsed.data;
      const trace = await executions.nativeRunTrace?.(workflowId, runId);
      if (!trace) return notFound(reply);
      return reply.header('Cache-Control', 'no-store').send({ ...trace, namespace: executions.namespace });
    },
  );

  app.post(
    '/api/executions/temporal/:workflowId/:runId/greeting-reply',
    { preHandler: requireAction('admin') },
    async (request, reply) => {
      const ids = nativeRunParams.safeParse(request.params);
      if (!ids.success) return reply.code(400).send({ error: '运行标识无效' });
      const body = nativeGreetingBody.safeParse(request.body);
      if (!body.success) return reply.code(400).send({ error: '请输入 1 至 500 个字符的审批回复' });
      if (!executions.replyToNativeGreeting) return reply.code(501).send({ error: '此实例不支持审批回复' });
      const { workflowId, runId } = ids.data;
      const session = request.session as Session;
      if (await owns(session, workflowId)) return notFound(reply);
      const result = await executions.replyToNativeGreeting(workflowId, runId, body.data.reply);
      if (result === 'not_found') return notFound(reply);
      if (result === 'not_waiting') return reply.code(409).send({ error: '该运行已不再等待回复，请刷新状态' });
      if (result === 'not_confirmed') return reply.code(504).send({ error: '未能确认提交结果，请先刷新状态' });
      await trail(session, 'native_execution.greeting_replied', workflowId, { runId });
      return reply.code(200).send({ workflowId, runId, status: 'submitted' });
    },
  );

  app.post(
    '/api/executions/temporal/:workflowId/:runId/approval-decision',
    { preHandler: requireAction('admin') },
    async (request, reply) => {
      const ids = nativeRunParams.safeParse(request.params);
      const body = nativeApprovalBody.safeParse(request.body);
      if (!ids.success || !body.success) return reply.code(400).send({ error: 'invalid native approval decision' });
      if (!executions.decideNativeApproval) return reply.code(501).send({ error: 'native approvals not supported' });
      const { workflowId, runId } = ids.data;
      const session = request.session as Session;
      if (await owns(session, workflowId)) return notFound(reply);
      const { decision, reason } = body.data;
      const result = await executions.decideNativeApproval(workflowId, runId, decision);
      if (result === 'not_found') return notFound(reply);
      if (result === 'not_waiting') return reply.code(409).send({ error: 'this run is no longer waiting for approval' });
      if (result === 'unavailable') return reply.code(503).send({ error: 'could not confirm that the run is waiting for approval' });
      await trail(session, 'native_execution.approval_submitted', workflowId, { runId, decision, reason });
      // The signal is recorded; Temporal still needs to apply the decision.
      return reply.code(202).send({ workflowId, runId, status: 'submitted' });
    },
  );

  // Native runs use Temporal's run-scoped controls, not Metis's tenant-owned
  // lifecycle (whose cancel signals a Helix workflow). Never accept "latest".
  app.post(
    '/api/executions/temporal/:workflowId/:runId/:action',
    { preHandler: requireAction('admin') },
    async (request, reply) => {
      const parsed = nativeRunActionParams.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid native run identifiers or action' });
      const body = nativeRunActionBody.safeParse(request.body ?? {});
      if (!body.success) return reply.code(400).send({ error: 'invalid reason' });
      if (!executions.nativeRunAction) return reply.code(501).send({ error: 'native run actions not supported' });
      const { action, workflowId, runId } = parsed.data;
      const session = request.session as Session;
      if (await owns(session, workflowId)) return notFound(reply);
      const { reason } = body.data;
      const result = await executions.nativeRunAction(action, workflowId, runId, reason);
      if (result === 'not_found') return notFound(reply);
      if (result === 'not_running') return reply.code(409).send({ error: 'this run is no longer running' });
      await trail(session, `native_execution.${action}_requested`, workflowId, { runId, reason });
      return reply.code(202).send({ workflowId, runId, status: 'accepted' });
    },
  );
}
