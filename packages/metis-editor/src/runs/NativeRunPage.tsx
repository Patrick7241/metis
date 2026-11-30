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

import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { Background, Controls, MarkerType, Position, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ApiError } from '../api.js';
import { useTheme } from '../theme.js';
import { NativeGreetingPanel } from './NativeGreetingPanel.js';
import { NativeApprovalPanel } from './NativeApprovalPanel.js';
import { NativeStepDetails, NativeStepStatus, stepLabel } from './NativeStepDetails.js';
import { useI18n, type Message } from '../i18n.js';
import { NativeRunFacts } from './NativeRunFacts.js';
import { getNativeRunTrace, type NativeRunTrace } from './temporal-api.js';
import { temporalWebUiHref } from './temporal-ui.js';
import { Icon } from '../ui/Icon.js';

const REFRESH_MS = 5000;

function nodeType(index: number, count: number): string {
  if (index === 0) return 'input';
  return index === count - 1 ? 'output' : 'default';
}

function RunCanvas({ steps, workflowType, selectedId, onSelect }: {
  steps: NativeRunTrace['steps'];
  workflowType?: string;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme((state) => state.theme);
  const { nodes, edges } = useMemo(() => ({
    nodes: steps.map((step, index) => ({
      id: step.id,
      type: nodeType(index, steps.length),
      position: { x: index * 238, y: 0 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      className: `native-trace-node${step.id === selectedId ? ' is-inspected' : ''}`,
      data: {
        label: (
          <button type="button" className="native-step-button nodrag nopan" aria-controls="native-step-details"
            aria-pressed={step.id === selectedId} onClick={() => onSelect(step.id)}>
             <strong>{stepLabel(step, t, workflowType)}</strong>
            <NativeStepStatus state={step.state} />
          </button>
        ),
      },
    })),
    edges: steps.slice(1).map((step, index) => ({
      id: `${steps[index].id}:${step.id}`,
      source: steps[index].id,
      target: step.id,
      markerEnd: { type: MarkerType.ArrowClosed },
    })),
  }), [steps, selectedId, onSelect, workflowType, t]);

  return (
    <div className="native-trace-canvas">
      <ReactFlow
        colorMode={theme}
        ariaLabelConfig={{
          'controls.ariaLabel': t('Control Panel'),
          'controls.zoomIn.ariaLabel': t('Zoom In'),
          'controls.zoomOut.ariaLabel': t('Zoom Out'),
          'controls.fitView.ariaLabel': t('Fit View'),
        }}
        nodes={nodes}
        edges={edges}
        fitView={steps.length <= 5}
        fitViewOptions={{ maxZoom: 1, minZoom: 0.15 }}
        defaultViewport={{ x: 24, y: 112, zoom: 1 }}
        minZoom={0.15}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
      >
        <Background color="var(--border-strong)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

function NativeRunView({ workflowId, runId }: { workflowId: string; runId: string }) {
  const { t } = useI18n();
  const [trace, setTrace] = useState<NativeRunTrace>();
  const [error, setError] = useState<Message>();
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polling = false;
    let resultRetries = 3;
    const load = async () => {
      try {
        const latest = await getNativeRunTrace(workflowId, runId);
        if (!active) return;
        setTrace(latest);
        setError(undefined);
        // The closed demo result is retrieved separately; retry a transient result-read failure.
        polling = latest.status === 'RUNNING'
          || (latest.status === 'COMPLETED' && latest.greeting === null && resultRetries-- > 0);
      } catch (err: unknown) {
        if (!active) return;
        const unavailable = err instanceof ApiError && [401, 403, 404].includes(err.status);
        if (unavailable) {
          polling = false;
          setTrace(undefined);
        }
        setError(unavailable ? 'This native run is not available.' : 'Could not refresh the native run.');
      }
      if (polling) timer = setTimeout(() => void load(), REFRESH_MS);
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [workflowId, runId, refresh]);

  const steps = trace?.steps;
  const location = useLocation();
  const origin = location.state as { from?: string; fromState?: unknown } | null;
  const from = origin?.from ?? '/operate';
  const fromWorkflows = from === '/workflows' || from.startsWith('/workflows?');
  const back = from === '/' || fromWorkflows || from === '/reviews' || from.startsWith('/operate?') ? from : '/operate';
  let backLabel = t('Back to Operate');
  if (fromWorkflows) backLabel = t('Back to workflows');
  else if (back === '/') backLabel = t('Back to Overview');
  else if (back === '/reviews') backLabel = t('Back to Reviews');
  const webUi = trace?.namespace && temporalWebUiHref({ namespace: trace.namespace, workflowId, runId });
  const selected = steps?.find((step) => step.id === selectedId)
    ?? steps?.slice().reverse().find((step) => ['running', 'waiting', 'scheduled'].includes(step.state))
    ?? steps?.at(-1);

  return (
    <main className="shell-main exec-page" aria-label={t('Native Temporal run')}>
      <div className="page-head">
        <div>
          <h1 className="page-title">{workflowId}</h1>
          {trace && <p className="exec-id mono">{trace.workflowType}</p>}
        </div>
        <div className="exec-actions">
          <button type="button" className="btn" onClick={() => setRefresh((n) => n + 1)}>{t('Refresh')}</button>
          {webUi && <a className="btn" href={webUi} target="_blank" rel="noreferrer" aria-label={t('View exact run in Temporal Web UI')}>
            <Icon name="external" size={15} /> {t('Temporal Web UI')}
          </a>}
          <Link className="btn" to={back} state={origin?.fromState}>{backLabel}</Link>
        </div>
      </div>
      {trace && <NativeRunFacts trace={trace} />}
      {trace?.nativeApproval !== undefined && (
        <NativeApprovalPanel approval={trace.nativeApproval} workflowId={workflowId} runId={runId} onRefresh={() => setRefresh((n) => n + 1)} />
      )}
      <section aria-label={t('Read-only run canvas')}>
        <div className="native-trace-intro">
          <h2>{t('Read-only run canvas')}</h2>
          <p>{t('Click a node to see its state and history. Arrows show the recorded order, not all possible paths.')}</p>
        </div>
        {error && <p role="alert">{t(error)}</p>}
        {!trace && !error && <p role="status">{t('Loading the run…')}</p>}
        {trace?.truncated && <p className="help">{t('Only the beginning of this run is shown because its history is large.')}</p>}
        {steps && selected && (
          <div className="native-trace-layout">
            <RunCanvas steps={steps} workflowType={trace?.workflowType} selectedId={selected.id} onSelect={setSelectedId} />
            <NativeStepDetails step={selected} steps={steps} workflowType={trace?.workflowType} onSelect={setSelectedId} />
          </div>
        )}
        {steps?.length === 0 && <p>{t('No steps have been recorded.')}</p>}
      </section>
      {trace?.status === 'COMPLETED' && trace.greeting === null && (
        <p role="status" className="help">{t('The run finished, but the dialogue could not be loaded. Select Refresh to try again.')}</p>
      )}
      {trace?.greeting && (
        <NativeGreetingPanel conversation={trace.greeting} workflowId={workflowId} runId={runId} onRefresh={() => setRefresh((n) => n + 1)} />
      )}
    </main>
  );
}

export function NativeRunPage() {
  const { workflowId, runId } = useParams();
  if (!workflowId || !runId) return null;
  return <NativeRunView key={JSON.stringify([workflowId, runId])} workflowId={workflowId} runId={runId} />;
}