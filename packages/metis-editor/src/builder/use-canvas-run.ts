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
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { joinRoom, onWorkflowEvent } from '../socket.js';
import { statesFromLogs, type NodeRunStatus } from './run-paint.js';

export type ManualRun = { executionId: string; workflowId: string; status?: string; watching: boolean };
export const needsRunStatus = (status: string | undefined) => !status || status === 'running' || status === 'waiting';

const emptyPaint = { states: {}, badges: {}, degraded: {}, degradedRun: false } satisfies ReturnType<typeof statesFromLogs> & { degradedRun: boolean };
const statusByEvent: Record<string, NodeRunStatus> = {
  'workflow.node.started': 'running',
  'workflow.node.completed': 'completed',
  'workflow.node.failed': 'failed',
};

export function useCanvasRun(workflowId: string | undefined, replayRun: string | undefined) {
  const [latestRun, setLatestRun] = useState<ManualRun>();
  const [paint, setPaint] = useState<ReturnType<typeof statesFromLogs> & { degradedRun: boolean }>(emptyPaint);
  const [replayStatus, setReplayStatus] = useState<string>();
  const manualRun = latestRun?.workflowId === workflowId ? latestRun : undefined;
  const executionId = replayRun ?? manualRun?.executionId;

  useEffect(() => {
    if (!executionId) return undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fetchRun = async (attempt: number) => {
      let status: string | undefined;
      try {
        const detail = await api.execution(executionId);
        if (!active) return;
        ({ status } = detail.meta);
        setPaint({ ...statesFromLogs(detail.logs), degradedRun: Boolean(detail.meta.degraded) });
      } catch {
        if (!active) return;
        // The start response can precede the first stored event for this run.
      }
      if (replayRun) {
        setReplayStatus(status ?? 'unknown');
        if (status && needsRunStatus(status)) timer = setTimeout(() => void fetchRun(attempt + 1), 2000);
        return;
      }
      const watching = attempt < 25 && needsRunStatus(status);
      setLatestRun((current) => current?.executionId === executionId
        ? { ...current, status: status ?? current.status, watching }
        : current);
      if (watching) timer = setTimeout(() => void fetchRun(attempt + 1), 600);
    };
    void fetchRun(0);
    return () => { active = false; clearTimeout(timer); };
  }, [executionId, replayRun]);

  useEffect(() => {
    if (!workflowId || executionId) return undefined;
    // With no specific run selected, still show runs started by a trigger.
    const leave = joinRoom(`workflow:${workflowId}`);
    const off = onWorkflowEvent((event) => {
      if (event.workflowId !== workflowId) return;
      if (event.name === 'workflow.execution.started') setPaint(emptyPaint);
      const status = statusByEvent[event.name];
      const nodeId = event.nodeId;
      if (status && nodeId) {
        setPaint((current) => ({ ...current, states: { ...current.states, [nodeId]: status } }));
      }
    });
    return () => { off(); leave(); };
  }, [workflowId, executionId]);

  return {
    manualRun, paint, replayStatus,
    beginRun: (id: string, execution: string) => setLatestRun({ executionId: execution, workflowId: id, watching: true }),
    clear: () => { setLatestRun(undefined); setPaint(emptyPaint); setReplayStatus(undefined); },
  };
}