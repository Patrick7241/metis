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
import { api, type RunLog } from '../api.js';
import { useFlow } from '../flow-store.js';
import { joinRoom, onWorkflowEvent } from '../socket.js';
import { statesFromLogs, type NodeRunStatus } from './run-paint.js';

type ParkedSignal = RunLog & { signalType: string };
export type ManualRun = { executionId: string; status?: string; watching: boolean; logs: RunLog[]; signal?: ParkedSignal };
export const needsRunStatus = (status: string | undefined) => !status || status === 'running' || status === 'waiting';

const emptyPaint = { states: {}, badges: {}, degraded: {}, degradedRun: false } satisfies ReturnType<typeof statesFromLogs> & { degradedRun: boolean };
const statusByEvent: Record<string, NodeRunStatus> = {
  'workflow.node.started': 'running',
  'workflow.node.completed': 'completed',
  'workflow.node.failed': 'failed',
};

export function useCanvasRun(workflowId: string | undefined, replayRun: string | undefined) {
  const lastRunId = useFlow((flow) => flow.lastRunId);
  const [latestRun, setLatestRun] = useState<ManualRun>();
  const [paint, setPaint] = useState<ReturnType<typeof statesFromLogs> & { degradedRun: boolean }>(emptyPaint);
  const [replayStatus, setReplayStatus] = useState<string>();
  const [replayLogs, setReplayLogs] = useState<RunLog[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const pendingRun = lastRunId ? { executionId: lastRunId, watching: true, logs: [] } : undefined;
  const manualRun = latestRun?.executionId === lastRunId ? latestRun : pendingRun;
  const executionId = replayRun ?? manualRun?.executionId;

  useEffect(() => {
    if (!executionId) return undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fetchRun = async (attempt: number) => {
      let status: string | undefined;
      let logs: RunLog[] | undefined;
      try {
        const detail = await api.execution(executionId);
        if (!active) return;
        ({ status } = detail.meta);
        ({ logs } = detail);
        setPaint({ ...statesFromLogs(logs), degradedRun: Boolean(detail.meta.degraded) });
      } catch {
        if (!active) return;
        // The start response can precede the first stored event for this run.
      }
      if (replayRun) {
        setReplayStatus(status ?? 'unknown');
        setReplayLogs(logs ?? []);
        if (status && needsRunStatus(status)) timer = setTimeout(() => void fetchRun(attempt + 1), 2000);
        return;
      }
      const signal = needsRunStatus(status) && logs ? waitingSignal(logs) : undefined;
      const watching = needsRunStatus(status) && (Boolean(signal) || attempt < 25);
      setLatestRun((current) => {
        const previous = current?.executionId === executionId ? current : undefined;
        return { executionId, status: signal ? 'waiting' : status ?? previous?.status, watching,
          logs: logs ?? previous?.logs ?? [], signal: logs ? signal : previous?.signal };
      });
      if (watching) timer = setTimeout(() => void fetchRun(signal ? 0 : attempt + 1), signal ? 2000 : 600);
    };
    void fetchRun(0);
    return () => { active = false; clearTimeout(timer); };
  }, [executionId, replayRun, refreshKey]);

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
    manualRun, paint, replayStatus, replayLogs,
    beginRun: (execution: string) => useFlow.getState().rememberRun(execution),
    refresh: () => setRefreshKey((value) => value + 1),
    clearReplay: () => { setPaint(emptyPaint); setReplayStatus(undefined); setReplayLogs([]); },
    clear: () => { useFlow.getState().rememberRun(); setLatestRun(undefined); setPaint(emptyPaint); setReplayStatus(undefined); },
  };
}

function waitingSignal(logs: RunLog[]): ParkedSignal | undefined {
  const latestByNode = new Set<string>();
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const row = logs[i]!;
    if (row.nodeType !== 'signal' || !row.nodeId || latestByNode.has(row.nodeId)) continue;
    if (row.outcome === 'completed' || row.outcome === 'failed' || row.event?.endsWith('.failed')) latestByNode.add(row.nodeId);
    if (row.event === 'workflow.node.waiting' && 'signalType' in row && typeof row.signalType === 'string' && row.signalType) {
      return { ...row, signalType: row.signalType };
    }
  }
  return undefined;
}