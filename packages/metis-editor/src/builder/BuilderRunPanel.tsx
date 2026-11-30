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
import { useState } from 'react';
import { Link } from 'react-router';
import type { CatalogueEntry, RunLog, WorkflowNode } from '../api.js';
import { statusText, useI18n } from '../i18n.js';
import { Icon } from '../ui/Icon.js';
import { stepDisplayName } from './node-copy.js';
import { StepResult } from './RunDataView.js';
import { RunSignalForm } from './RunSignalForm.js';
import { needsRunStatus, type ManualRun } from './use-canvas-run.js';

function stepResults(logs: RunLog[]) {
  const byStep = new Map<string, RunLog>();
  for (const row of logs) {
    if (row.nodeId && (row.output !== undefined || row.error || row.outcome === 'completed' || row.outcome === 'failed')) {
      byStep.set(row.nodeId, row);
    }
  }
  return [...byStep.entries()];
}

export function BuilderRunPanel({ run, nodes, catalogue, origin, expanded, onToggle, onEditStep, onRefresh }: {
  run: ManualRun;
  nodes: WorkflowNode[];
  catalogue: CatalogueEntry[];
  origin: { from: string };
  expanded: boolean;
  onToggle(): void;
  onEditStep(nodeId: string): void;
  onRefresh(): void;
}) {
  const { locale, t } = useI18n();
  const [picked, setPicked] = useState<string>();
  const steps = stepResults(run.logs);
  const active = steps.find(([id]) => id === picked) ?? steps.at(-1);
  const signal = run.signal;
  const checksPaused = !run.watching && needsRunStatus(run.status);
  const label = ([id, row]: [string, RunLog]) => {
    const node = nodes.find((candidate) => candidate.id === id);
    return node ? stepDisplayName(node.type, node.data.label, catalogue.find((entry) => entry.type === node.type), locale) : row.nodeType ?? id;
  };
  return <section className="builder-run-panel" aria-label={t('Run data')}>
    <header className="builder-run-head">
      <button type="button" className="btn btn-sm btn-quiet" aria-expanded={expanded} aria-controls="builder-run-body" onClick={onToggle}>
        <Icon name="list" size={15} /> {t('Run data')}
      </button>
      <span role="status" className="builder-run-status">
        {run.status ? t('Manual run: {status}', { status: statusText(run.status, t) }) : t('Run started')}
      </span>
      {checksPaused && <button type="button" className="btn btn-sm" onClick={onRefresh}>{t('Refresh status')}</button>}
      <Link className="btn btn-sm btn-quiet" to={`/executions/${encodeURIComponent(run.executionId)}`} state={origin}>{t('Run detail')}</Link>
    </header>
    <div id="builder-run-body" className="builder-run-body" hidden={!expanded}>
      {checksPaused && <p role="status" className="help">{t('Status checks paused. Open the run for its latest status.')}</p>}
      {signal && <RunSignalForm key={`${signal.nodeId}:${signal.sequence}`} executionId={run.executionId}
        signalType={signal.signalType} node={nodes.find((node) => node.id === signal.nodeId)} onSubmitted={onRefresh} />}
      {active ? <div className="builder-run-results">
        <div className="builder-run-steps" aria-label={t('Run steps')} role="group">
          {steps.map((step) => <button type="button" key={step[0]} className="btn btn-quiet"
            aria-pressed={active[0] === step[0]} onClick={() => setPicked(step[0])}>
            <Icon name={step[1].error || step[1].outcome === 'failed' ? 'alert' : 'check'} size={14} /> {label(step)}
          </button>)}
        </div>
        <div className="builder-run-output" key={active[0]}>
          <div className="builder-run-output-title">
            <h3>{label(active)}</h3>
            {nodes.some((node) => node.id === active[0]) && <button type="button" className="btn btn-sm" onClick={() => onEditStep(active[0])}>
              {t('Edit step')}
            </button>}
          </div>
          <StepResult log={active[1]} />
          {!active[1].error && active[1].output === undefined && <p className="help">{t('No step output recorded yet.')}</p>}
        </div>
      </div> : !signal && <p className="help">{t('No step output recorded yet.')}</p>}
    </div>
  </section>;
}