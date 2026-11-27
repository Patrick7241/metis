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
import { useState } from 'react';
import { api, ApiError, type TemporalExecution } from '../api.js';
import { useI18n, type Message } from '../i18n.js';
import { toast } from '../toast-store.js';
import { ConfirmDialog } from '../ui/ConfirmDialog.js';
import { Icon } from '../ui/Icon.js';
import { METIS_RUN_ACTIONS, RunResults, type MetisRunAction } from './RunResults.js';
import { RunSearch } from './RunSearch.js';
import { useNativeRunControls } from './use-native-run-controls.js';
import { STATUS_FILTERS, isStatusFilter, statusMessage, type StatusFilter, type useRunExplorer } from './use-run-explorer.js';

const VIEWS_KEY = 'metis-operate-views';
type View = { name: string; filter: StatusFilter };

function loadViews(): View[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((view): view is View => typeof view?.name === 'string' && isStatusFilter(view?.filter)) : [];
  } catch {
    return [];
  }
}

function StatusViews({ filter, change }: { filter: StatusFilter; change(filter: StatusFilter): void }) {
  const { t } = useI18n();
  const [views, setViews] = useState(loadViews);
  const store = (items: View[]) => {
    setViews(items);
    try { localStorage.setItem(VIEWS_KEY, JSON.stringify(items)); } catch { /* keep in memory */ }
  };
  const choose = (event: React.KeyboardEvent<HTMLDivElement>, index: number) => {
    const count = STATUS_FILTERS.length;
    const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const status = STATUS_FILTERS[next];
    if (status) change(status);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="explorer-filters">
      <div className="operate-filters" role="tablist" aria-label={t('Status filter')}
        onKeyDown={(event) => choose(event, STATUS_FILTERS.indexOf(filter))}>
        {STATUS_FILTERS.map((status) => <button type="button" key={status} role="tab" aria-selected={filter === status}
          id={`run-status-${status}`} aria-controls="run-results" tabIndex={filter === status ? 0 : -1}
          className={`seg-btn${filter === status ? ' active' : ''}`} onClick={() => change(status)}>{t(statusMessage(status))}</button>)}
      </div>
      <div className="explorer-views" role="group" aria-label={t('Saved status views')}>
        {views.map((view) => <span className="view-chip" key={view.name}>
          <button type="button" className="view-chip-apply" onClick={() => change(view.filter)}>{view.name}</button>
          <button type="button" className="view-chip-x" aria-label={t('Remove view {name}', { name: view.name })} onClick={() => store(views.filter((item) => item.name !== view.name))}>×</button>
        </span>)}
        <button type="button" className="btn btn-sm btn-ghost save-run-view" onClick={() => {
          const name = window.prompt(t('Name this view'), t(statusMessage(filter)))?.trim();
          if (name) store([...views.filter((item) => item.name !== name), { name, filter }]);
        }}><Icon name="save" size={14} /> {t('Save view')}</button>
      </div>
    </div>
  );
}

const actionConfirm = {
  cancel: ['Cancel {id}?', 'Graceful stop: the run finalises its own state'],
  terminate: ['Terminate {id}?', 'Hard stop: the workflow gets no say'],
  reset: ['Reset {id}?', 'Resetting the Metis execution replays work from the first task. External side effects may happen again.'],
} as const satisfies Record<MetisRunAction, readonly [Message, Message]>;

export function RunExplorerPanel({ explorer, namespace, workflows = false, refreshResources }: {
  explorer: ReturnType<typeof useRunExplorer>;
  namespace?: string;
  workflows?: boolean;
  refreshResources(): void;
}) {
  const { t } = useI18n();
  const { nativeBusy, nativeFeedback, stop } = useNativeRunControls(explorer.reload);
  const [busy, setBusy] = useState<string>();
  const [confirm, setConfirm] = useState<{ action: MetisRunAction; row: TemporalExecution }>();
  const refresh = () => { explorer.reload(); refreshResources(); };

  const act = async (action: MetisRunAction, row: TemporalExecution) => {
    setConfirm(undefined);
    setBusy(row.workflowId);
    try {
      const target = { runId: row.runId };
      if (action === 'cancel') await api.cancelExecution(row.workflowId, target);
      if (action === 'terminate') await api.terminateExecution(row.workflowId, target);
      if (action === 'reset') await api.resetExecution(row.workflowId, target);
      await explorer.reload();
      refreshResources();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 409) toast.error(t('This run is no longer running.'));
      else toast.error(t('{action} failed for {id}', { action: t(METIS_RUN_ACTIONS[action]), id: row.workflowId }));
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) explorer.reload();
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section id={workflows ? 'workflow-runs' : 'operate-runs'} className="console-panel explorer-panel" aria-label={t('Runs board')}>
      <header className="console-panel-head">
        <h2>{t(workflows ? 'Temporal runs' : 'Run explorer')}</h2>
        <div className="explorer-head-actions">
          {namespace && <span className="namespace-tag" title={t('Connected namespace')}><Icon name="database" size={14} /><span className="mono">{namespace}</span></span>}
          {workflows && <button type="button" className="btn btn-sm btn-icon" aria-label={t('Refresh')} title={t('Refresh')} onClick={refresh}>
            <Icon name="refresh" size={16} />
          </button>}
        </div>
      </header>
      <RunSearch key={JSON.stringify([explorer.field, explorer.value])} field={explorer.field} value={explorer.value} onSearch={explorer.search} />
      <StatusViews filter={explorer.filter} change={explorer.setFilter} />
      {explorer.filter === 'Waiting' && <p className="console-panel-hint">{t('Waiting only reflects waits reported by Metis. More runs may be on the next page.')}</p>}
      {nativeFeedback && <p className="console-panel-hint" role={nativeFeedback.failed ? 'alert' : 'status'}>{nativeFeedback.text}</p>}
      {explorer.error && <div role="alert" className="console-notice run-error">{t(explorer.error)}
        <button type="button" className="btn btn-sm" onClick={refresh}>{t('Retry')}</button>
      </div>}
      <div id="run-results" role="tabpanel" aria-labelledby={`run-status-${explorer.filter}`} aria-busy={explorer.loading}>
        {explorer.loading && !explorer.hasPage && <p className="overview-empty" role="status">{t('Loading…')}</p>}
        {explorer.hasPage && (!explorer.error || explorer.rows.length > 0) && <RunResults rows={explorer.rows}
          returnState={explorer.returnState} namespace={namespace} showWorkflowsLink={!workflows}
          unfiltered={explorer.filter === 'All' && !explorer.value && !explorer.back && !explorer.next}
          actions={{ busy, nativeBusy, stop: (kind, row) => void stop(kind, row), act: (action, row) => setConfirm({ action, row }) }} />}
      </div>
      {(explorer.back || explorer.next) && <footer className="console-panel-foot explorer-pagination">
        {explorer.pageNumber && <p>{t('Page {number}', { number: explorer.pageNumber })}</p>}
        <div>
          <button type="button" className="btn btn-sm" disabled={!explorer.back} onClick={explorer.back}>{t(explorer.pageNumber ? 'Previous' : 'First page')}</button>
          <button type="button" className="btn btn-sm" disabled={!explorer.next} onClick={explorer.next}>{t('Next')} <Icon name="chevron" size={14} /></button>
        </div>
      </footer>}
      {confirm && <ConfirmDialog title={t(actionConfirm[confirm.action][0], { id: confirm.row.workflowName ?? confirm.row.workflowId })}
        body={`${t(actionConfirm[confirm.action][1])} · ${t('Run ID')}: ${confirm.row.runId}`} confirmLabel={t(METIS_RUN_ACTIONS[confirm.action])} cancelLabel={t('Keep run')}
        onConfirm={() => void act(confirm.action, confirm.row)} onCancel={() => setConfirm(undefined)} />}
    </section>
  );
}