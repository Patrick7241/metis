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
import { WorkflowNotFoundError, type Client } from '@temporalio/client';
import type { NativeApproval, NativeApprovalDecision, NativeApprovalResult, NativeRunStep } from '@mindlynx/metis-ports';

export function isModelLifecycle({ type, taskQueue }: { type: string; taskQueue?: string }): boolean {
  return type === 'ModelLifecycle' && taskQueue === 'model-lifecycle-demo';
}

function waitingSince(history: unknown): string | undefined {
  const last: unknown = Array.isArray(history) ? history.at(-1) : undefined;
  if (!last || typeof last !== 'object' || !('stage' in last) || last.stage !== 'awaiting_approval') return undefined;
  const at = 'at' in last && typeof last.at === 'string' ? Date.parse(last.at) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
}

const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 200) || undefined : undefined;

/** Project only the known business states and display fields. Null is an unreadable state. */
export function modelLifecycleState(state: unknown): { step?: NativeRunStep; approval?: NativeApproval } | null {
  if (!state || typeof state !== 'object' || !('stage' in state)) return null;
  if (state.stage === 'awaiting_approval') {
    return {
      step: { id: 'business-approval', label: 'Waiting for approval', state: 'waiting', kind: 'business' },
      approval: {
        kind: 'model-lifecycle',
        model: label('model' in state ? state.model : undefined),
        revision: label('revision' in state ? state.revision : undefined),
        waitingSince: waitingSince('history' in state ? state.history : undefined),
      },
    };
  }
  if (state.stage === 'awaiting_offline_confirmation') {
    return { step: { id: 'business-offline', label: 'Waiting for retirement confirmation', state: 'waiting', kind: 'business' } };
  }
  return ['starting', 'validating', 'rejected', 'canary_testing', 'released', 'migration_window', 'completed']
    .some((stage) => stage === state.stage) ? {} : null;
}

export async function submitModelLifecycleDecision(
  client: Client, workflowId: string, runId: string, decision: NativeApprovalDecision,
): Promise<NativeApprovalResult> {
  const handle = client.workflow.getHandle(workflowId, runId);
  try {
    return await client.connection.withDeadline(Date.now() + 5000, async () => {
      const description = await handle.describe();
      if (description.runId !== runId || !isModelLifecycle(description)) return 'not_found';
      if (description.status.name !== 'RUNNING') return 'not_waiting';
      const model = await handle.query('status').then(modelLifecycleState, () => null);
      if (model === null) return 'unavailable';
      if (!model.approval) return 'not_waiting';
      // The workflow owns its decision and ignores signals after leaving this stage.
      await handle.signal(decision === 'approved' ? 'approve' : 'reject');
      return 'submitted';
    });
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) return 'not_found';
    throw error;
  }
}