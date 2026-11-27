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
import type { ExecutionLogItem, WorkflowStore } from '@mindlynx/metis-data-gateway';
import type { Session } from '@mindlynx/metis-ports';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAction } from './auth-gate.js';

const RUNS_PER_PAGE = 25;
const cursorShape = z.object({ sort: z.string(), base: z.string() });
const queryShape = z.object({
  executionId: z.string().min(1).max(1000).optional(),
  cursor: z.string().min(1).max(4096).regex(/^[A-Za-z0-9_-]+$/).optional(),
});

function isRunCursor(cursor: string): boolean {
  try {
    return cursorShape.safeParse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))).success;
  } catch {
    return false;
  }
}

const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined;
const timestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString()
  : undefined;

interface ApprovalDecision {
  nodeId: string;
  sequence: number;
  title?: string;
  decision: 'approved' | 'rejected';
  actor?: string;
  reason?: string;
  expired: boolean;
  at: string;
}

function readDecision(log: ExecutionLogItem, nodeId: string, title: string | undefined): ApprovalDecision | undefined {
  if (log.event !== 'workflow.node.completed' || log.nodeType !== 'approval') return undefined;
  const record = log.output as Record<string, unknown> | undefined;
  const decision = record?.decision;
  if (decision !== 'approved' && decision !== 'rejected') return undefined;
  const at = timestamp(record?.at) ?? timestamp(log.at);
  const expired = decision === 'rejected' && record?.expired === true;
  const actor = text(record?.approver);
  if (!at || (!expired && !actor)) return undefined;
  return { nodeId, sequence: log.sequence, title, decision, at, actor, expired, reason: text(record?.reason) };
}

/** The workflow's verdict, not the audit entry for a submitted signal. A
 * refused or undelivered answer has no completion, so it is not a decision. */
function approvalDecisions(logs: ExecutionLogItem[]): ApprovalDecision[] {
  const titles = new Map<string, string | undefined>();
  const decisions = new Map<number, ApprovalDecision>();
  for (const log of logs) {
    if (typeof log.nodeId !== 'string') continue;
    if (log.event === 'workflow.node.waiting') {
      const details = log.details as { kind?: unknown; title?: unknown } | undefined;
      if (details?.kind === 'approval') titles.set(log.nodeId, text(details.title));
    }
    const decision = readDecision(log, log.nodeId, titles.get(log.nodeId));
    // Activity retries share a sequence. Keep the latest logged attempt.
    if (decision) decisions.set(log.sequence, decision);
  }
  return [...decisions.values()];
}

export function registerReviewHistoryRoute(app: FastifyInstance, store: WorkflowStore): void {
  app.get('/api/reviews/history', { preHandler: requireAction('view') }, async (request, reply) => {
    const { tenantId } = request.session as Session;
    const parsed = queryShape.safeParse(request.query);
    if (!parsed.success || (parsed.data.cursor && (parsed.data.executionId || !isRunCursor(parsed.data.cursor)))) {
      return reply.code(400).send({ error: 'invalid approval history filter or cursor' });
    }
    const { executionId, cursor } = parsed.data;
    // Page the tenant's stored runs (not Temporal visibility), including active
    // runs and archived ones. Reading by exact run also finds a decision just
    // submitted on a run that started well before the first page.
    const page = executionId ? undefined : await store.listExecutions(tenantId, { limit: RUNS_PER_PAGE, cursor });
    const details = await Promise.all((executionId ? [executionId] : page?.items.map((row) => row.executionId) ?? [])
      .map((id) => store.getExecution(tenantId, id)));
    if (executionId && !details[0]) return reply.code(404).send({ error: 'execution not found' });

    const names = new Map<string, ReturnType<WorkflowStore['getLatestVersion']>>();
    const groups = await Promise.all(details.map(async (detail) => {
      if (!detail) return [];
      const decisions = approvalDecisions(detail.logs);
      if (decisions.length === 0) return [];
      const { workflowId, executionId } = detail.meta;
      let lookup = names.get(workflowId);
      if (!lookup) {
        lookup = store.getLatestVersion(tenantId, workflowId);
        names.set(workflowId, lookup);
      }
      const workflowName = (await lookup)?.name;
      return decisions.map((decision) => ({ ...decision, workflowName, executionId }));
    }));
    return reply.send({ items: groups.flat().sort((a, b) => b.at.localeCompare(a.at)), cursor: page?.cursor });
  });
}