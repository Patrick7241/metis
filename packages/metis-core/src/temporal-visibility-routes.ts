/*
 * Copyright 2026 Seillen Ltd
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
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isMetisWorkflowType, temporalVisibilityLiteral, temporalVisibilityPrefix, type ExecutionPort, type IdentityPort, type Session } from '@mindlynx/metis-ports';
import type { WorkflowStore } from '@mindlynx/metis-data-gateway';
import { deriveWhereabouts, labelMapOf } from './whereabouts.js';

const statuses = ['Running', 'Completed', 'Failed', 'Canceled', 'Terminated', 'ContinuedAsNew', 'TimedOut'] as const;
const searchFields = { workflowId: 'WorkflowId', runId: 'RunId', workflowType: 'WorkflowType' } as const;

const pageQuery = z.object({
  status: z.enum(statuses).optional(),
  includeNativeApprovals: z.literal('true').optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().safe().int().min(1)).optional(),
  cursor: z.string().min(1).max(4096).regex(/^[A-Za-z0-9_-]+$/).optional(),
  field: z.enum(['workflowId', 'runId', 'workflowType']).optional(),
  value: z.string().min(1).max(1000).regex(/^[^\p{Cc}]+$/u).optional(),
}).refine(({ field, value }) => (field === undefined) === (value === undefined), { message: 'field and value must be supplied together' });

type PageQuery = z.infer<typeof pageQuery>;
const resultField = { workflowId: 'workflowId', runId: 'runId', workflowType: 'type' } as const;

function visibilityQuery({ status, field, value }: PageQuery): string | undefined {
  const clauses: string[] = [];
  if (status) clauses.push(`ExecutionStatus="${status}"`);
  if (field && value) {
    const prefix = temporalVisibilityPrefix(value);
    if (prefix === value) clauses.push(`${searchFields[field]}=${temporalVisibilityLiteral(value)}`);
    else if (prefix) clauses.push(`${searchFields[field]} STARTS_WITH ${temporalVisibilityLiteral(prefix)}`);
  }
  return clauses.join(' AND ') || undefined;
}

export function registerTemporalVisibilityRoute(app: FastifyInstance, store: WorkflowStore, executions: ExecutionPort) {
  app.get('/api/executions/temporal', async (request, reply) => {
    const parsed = pageQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid Temporal visibility filter or cursor' });
    const session = request.session as Session;
    const { tenantId } = session;
    const identity = (app as unknown as { metisIdentity: IdentityPort }).metisIdentity;
    const canEdit = identity.can(session, 'edit');
    const canAdmin = identity.can(session, 'admin');
    const { cursor, limit = 50 } = parsed.data;
    if (cursor && !executions.listPage) return reply.code(400).send({ error: 'pagination unavailable' });
    const options = { limit: Math.min(limit, 100), query: visibilityQuery(parsed.data), cursor };
    const page = executions.listPage ? await executions.listPage(options) : { items: await executions.list?.(options) ?? [] };
    const { field, value } = parsed.data;
    // Older Temporal SQLite Visibility versions escape quotes/backslashes a
    // second time. Prefilter by a safe prefix and compare full values here.
    const candidates = field && value && temporalVisibilityPrefix(value) !== value
      ? page.items.filter((row) => row[resultField[field]] === value)
      : page.items;

    // Exact tenant-scoped metadata lookups preserve identity for older runs
    // and do not read logs for closed executions. Cache by definition and ID.
    const metaById = new Map<string, ReturnType<WorkflowStore['getExecutionMeta']>>();
    const definitions = new Map<string, ReturnType<WorkflowStore['getLatestVersion']>>();
    const items = await Promise.all(candidates.map(async (item) => {
      let lookup = metaById.get(item.workflowId);
      if (!lookup) {
        lookup = store.getExecutionMeta(tenantId, item.workflowId);
        metaById.set(item.workflowId, lookup);
      }
      const meta = await lookup;
      const status = meta?.status ?? item.status;
      const metisWorkflowId = meta ? String(meta.workflowId) : undefined;
      const managed = !!meta || isMetisWorkflowType(item.type);
      const canManageNative = canAdmin && !managed;
      let info: Awaited<ReturnType<WorkflowStore['getLatestVersion']>>;
      if (metisWorkflowId) {
        let definition = definitions.get(metisWorkflowId);
        if (!definition) {
          definition = store.getLatestVersion(tenantId, metisWorkflowId);
          definitions.set(metisWorkflowId, definition);
        }
        info = await definition;
      }
      const base = {
        ...item,
        status,
        temporalStatus: item.status,
        source: managed ? 'metis' : 'native',
        workflowName: info?.name,
        metisWorkflowId,
        definitionVersion: meta?.definitionVersion,
        definitionChangeset: meta?.definitionChangeset,
        metisActionsAvailable: canEdit && !!meta && isMetisWorkflowType(item.type),
        nativeTraceAvailable: canManageNative && !!executions.nativeRunTrace,
        nativeActionsAvailable: canManageNative && !!executions.nativeRunAction && item.status === 'running',
      };
      if (canManageNative && parsed.data.includeNativeApprovals && item.status === 'running' && executions.decideNativeApproval) {
        return { ...base, nativeApproval: await executions.nativeApproval?.(item) };
      }
      if (!meta || status !== 'running' || item.status !== 'running') return base;
      const detail = await store.getExecution(tenantId, item.workflowId);
      if (!detail) return base;
      const labels = labelMapOf(info?.definition);
      return { ...base, ...deriveWhereabouts(detail.logs as Record<string, unknown>[], (nodeId) => labels.get(nodeId)) };
    }));
    return reply.send({ items, cursor: 'cursor' in page ? page.cursor : undefined });
  });
}