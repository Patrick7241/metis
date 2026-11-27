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
import type { Client, RawWorkflowExecutionInfo } from '@temporalio/client';
import type { ExecutionPort, TemporalExecutionSummary } from '@mindlynx/metis-ports';

// Protocol numbers from temporal/api/enums/v1/workflow.proto. Unspecified
// and new values are not reported as running (which would offer run actions).
const STATUS: readonly TemporalExecutionSummary['status'][] = [
  'unknown', 'running', 'completed', 'failed', 'cancelled', 'terminated', 'continued_as_new', 'timed_out', 'paused',
];

function isoTime(value: RawWorkflowExecutionInfo['startTime']): string | undefined {
  if (!value) return undefined;
  const date = new Date(Number(value.seconds ?? 0) * 1000 + Math.floor((value.nanos ?? 0) / 1_000_000));
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export async function readVisibilityPage(
  client: Client,
  namespace: string,
  options: Parameters<NonNullable<ExecutionPort['listPage']>>[0],
) {
  // Unlike the SDK iterator, the service response preserves Temporal's page
  // token. Only copy safe display metadata; memo and search values need not be decoded.
  const response = await client.connection.withDeadline(Date.now() + 8000, () => client.workflowService.listWorkflowExecutions({
    namespace,
    query: options.query,
    pageSize: options.limit,
    nextPageToken: options.cursor ? Buffer.from(options.cursor, 'base64url') : undefined,
  }));
  const items = (response.executions ?? []).flatMap((row): TemporalExecutionSummary[] => {
    if (!row.execution?.workflowId || !row.execution.runId) return [];
    return [{
      workflowId: row.execution.workflowId,
      runId: row.execution.runId,
      type: row.type?.name ?? '',
      status: STATUS[row.status ?? 0] ?? 'unknown',
      startTime: isoTime(row.startTime),
      closeTime: isoTime(row.closeTime),
      historyLength: row.historyLength == null ? undefined : Number(row.historyLength),
      taskQueue: row.taskQueue ?? undefined,
    }];
  });
  const cursor = response.nextPageToken?.length ? Buffer.from(response.nextPageToken).toString('base64url') : undefined;
  return { items, cursor };
}