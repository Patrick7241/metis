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

import { request, type WaitingOn } from '../api.js';

/** One execution as Temporal's visibility API reports it (the UI view). */
export interface TemporalExecution {
  workflowId: string;
  runId: string;
  type: string;
  status: string;
  startTime?: string;
  closeTime?: string;
  historyLength?: number;
  taskQueue?: string;
  source?: 'metis' | 'native';
  temporalStatus?: string;
  metisActionsAvailable?: boolean;
  /** The METIS workflow this run belongs to (name + id), when known. */
  workflowName?: string;
  metisWorkflowId?: string;
  /** Which definition version this run executed. */
  definitionVersion?: number;
  definitionChangeset?: number;
  /** Whereabouts for running executions: parked or actively at a step. */
  runState?: 'waiting' | 'running';
  waitingOn?: WaitingOn;
  atNode?: string;
  nativeTraceAvailable?: boolean;
  nativeActionsAvailable?: boolean;
  nativeApproval?: NativeApproval | null;
}

export interface NativeApproval {
  kind: 'model-lifecycle';
  model?: string;
  revision?: string;
  waitingSince?: string;
}

export interface OperateSummary {
  namespace?: string;
  counts?: Record<string, number>;
  queue?: {
    taskQueue: string;
    pollers: { identity: string; lastAccessTime?: string }[];
    backlogCount?: number;
    backlogAgeSeconds?: number;
  };
}

export type VisibilityField = 'workflowId' | 'runId' | 'workflowType';

export function listTemporalExecutions(options: {
  status?: string; limit?: number; cursor?: string; field?: VisibilityField; value?: string; includeNativeApprovals?: boolean;
} = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set('status', options.status);
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.includeNativeApprovals) params.set('includeNativeApprovals', 'true');
  if (options.field && options.value) {
    params.set('field', options.field);
    params.set('value', options.value);
  }
  const suffix = params.size ? `?${params}` : '';
  return request<{ items: TemporalExecution[]; cursor?: string }>('GET', `/api/executions/temporal${suffix}`);
}

export const getOperateSummary = () => request<OperateSummary>('GET', '/api/operate/summary');

export interface NativeRunTrace {
  namespace?: string;
  workflowId: string;
  runId: string;
  workflowType: string;
  status: string;
  steps: NativeRunStep[];
  truncated: boolean;
  info?: {
    taskQueue?: string;
    startTime?: string;
    closeTime?: string;
    historyLength?: number;
    parent?: { workflowId: string; runId: string };
    pendingActivities: {
      id: string;
      type: string;
      state: 'scheduled' | 'started' | 'cancel_requested' | 'unknown';
      attempt?: number;
      maximumAttempts?: number;
    }[];
    pendingActivityCount: number;
  };
  greeting?: NativeGreetingConversation | null;
  nativeApproval?: NativeApproval | null;
}

export interface NativeRunStep {
  id: string;
  label: string;
  state: 'scheduled' | 'completed' | 'running' | 'waiting' | 'failed' | 'cancelled' | 'terminated' | 'unknown';
  kind?: 'workflow' | 'activity' | 'timer' | 'child' | 'signal' | 'update' | 'business';
  events?: {
    id: string;
    at?: string;
    phase: 'recorded' | 'scheduled' | 'started' | 'accepted' | 'completed' | 'failed' | 'cancelled'
      | 'terminated' | 'timed_out' | 'continued_as_new';
  }[];
  attempt?: number;
}

export type NativeGreetingConversation =
  | { stage: 'awaiting_reply'; greeting: string }
  | { stage: 'completed'; greeting: string; reply: string; dialogue: string };

const runIdsPath = (workflowId: string, runId: string) =>
  `${encodeURIComponent(workflowId)}/${encodeURIComponent(runId)}`;

export const nativeRunHref = (workflowId: string, runId: string) => `/operate/temporal/${runIdsPath(workflowId, runId)}`;

export function temporalRunHref(run: TemporalExecution): string | undefined {
  if (run.nativeTraceAvailable) return nativeRunHref(run.workflowId, run.runId);
  if (run.metisWorkflowId) return `/executions/${encodeURIComponent(run.workflowId)}`;
  return undefined;
}

export const getNativeRunTrace = (workflowId: string, runId: string) => request<NativeRunTrace>(
  'GET', `/api/executions/temporal/${runIdsPath(workflowId, runId)}/trace`,
);

export const replyToNativeGreeting = (workflowId: string, runId: string, reply: string) => request<{
  workflowId: string; runId: string; status: 'submitted';
}>('POST', `/api/executions/temporal/${runIdsPath(workflowId, runId)}/greeting-reply`, { reply });

export const decideNativeApproval = (workflowId: string, runId: string, decision: 'approved' | 'rejected', reason: string) => request<{
  workflowId: string; runId: string; status: 'submitted';
}>('POST', `/api/executions/temporal/${runIdsPath(workflowId, runId)}/approval-decision`, { decision, reason });

export const stopNativeRun = (action: 'cancel' | 'terminate', workflowId: string, runId: string) => request<{
  workflowId: string; runId: string; status: 'accepted';
}>('POST', `/api/executions/temporal/${runIdsPath(workflowId, runId)}/${action}`);