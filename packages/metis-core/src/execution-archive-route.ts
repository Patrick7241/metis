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
import type { FastifyInstance } from 'fastify';
import { temporalVisibilityLiteral, temporalVisibilityPrefix, type ExecutionPort } from '@mindlynx/metis-ports';
import type { WorkflowStore } from '@mindlynx/metis-data-gateway';

async function scanArchiveChunk(listPage: NonNullable<ExecutionPort['listPage']>, group: string[], visible: Set<string>, query?: string) {
  let cursor: string | undefined;
  for (let index = 0; index < 10; index++) {
    const page = await listPage({ query, limit: 100, cursor });
    for (const row of page.items) visible.add(row.workflowId);
    if (!page.cursor || group.every((id) => visible.has(id))) return;
    if (page.cursor === cursor) break;
    cursor = page.cursor;
  }
  throw new Error('Could not complete archive comparison');
}

export async function visibleArchiveCandidates(executions: ExecutionPort, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  if (!executions.listPage) {
    if (!executions.list) throw new Error('Temporal Visibility unavailable');
    const items = await executions.list({ limit: 100 });
    if (items.length >= 100) throw new Error('Cannot verify archive without paged Visibility');
    return new Set(items.map((row) => row.workflowId));
  }
  // Compare targeted IDs, not the most recent Visibility page, where
  // unrelated external runs can push out records that are still visible.
  const visible = new Set<string>();
  const chunkSize = 20;
  const listPage = executions.listPage.bind(executions);
  const plain = ids.filter((id) => temporalVisibilityPrefix(id) === id);
  for (let start = 0; start < plain.length; start += chunkSize) {
    const group = plain.slice(start, start + chunkSize);
    await scanArchiveChunk(listPage, group, visible, `WorkflowId IN (${group.map(temporalVisibilityLiteral).join(', ')})`);
  }
  for (const id of ids) {
    const prefix = temporalVisibilityPrefix(id);
    if (prefix === id) continue;
    await scanArchiveChunk(listPage, [id], visible, prefix ? `WorkflowId STARTS_WITH ${temporalVisibilityLiteral(prefix)}` : undefined);
  }
  return visible;
}

export function registerExecutionArchiveRoute(app: FastifyInstance, store: WorkflowStore, executions: ExecutionPort): void {
  app.get('/api/executions/archive', async (request, reply) => {
    const { tenantId } = request.session!;
    const known = await store.listExecutions(tenantId, { limit: 100 });
    // Loop children can already be accessed through the parent's related runs.
    const candidates = known.items.filter((meta) => meta.status !== 'running' && !meta.executionId.includes('-loop-'));
    let visible: Set<string>;
    try { visible = await visibleArchiveCandidates(executions, candidates.map((meta) => meta.executionId)); }
    catch { return reply.code(503).send({ error: 'Temporal Visibility unavailable for archive comparison' }); }
    const names = new Map<string, Promise<string | undefined>>();
    const name = (id: string) => {
      let value = names.get(id);
      if (!value) {
        value = store.getLatestVersion(tenantId, id).then((workflow) => workflow?.name);
        names.set(id, value);
      }
      return value;
    };
    const items = await Promise.all(candidates.filter((item) => !visible.has(item.executionId)).map(async (meta) => ({
      executionId: meta.executionId,
      workflowId: meta.workflowId,
      workflowName: await name(meta.workflowId),
      status: meta.status,
      startTime: meta.startTime,
      endTime: meta.endTime,
      definitionVersion: meta.definitionVersion,
      definitionChangeset: meta.definitionChangeset,
    })));
    return reply.send({ items, retentionDays: store.retentionDays, limited: !!known.cursor });
  });
}