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
import { Link } from 'react-router';
import type { TemporalExecution } from './api.js';
import { getOperateSummary, listTemporalExecutions, temporalRunHref, type OperateSummary } from './runs/temporal-api.js';
import { Icon } from './ui/Icon.js';
import { statusText, useI18n, type Message } from './i18n.js';
import { ConsoleHeader } from './ui/ConsoleHeader.js';
import { timeAgo } from './runs/format.js';
import { temporalWebUiHref } from './runs/temporal-ui.js';

const RECENT_LIMIT = 10;
const HEADLINES = [
  { key: 'total', label: 'Total runs', filter: '', icon: 'list' },
  { key: 'running', label: 'Running', filter: 'Running', icon: 'play' },
  { key: 'completed', label: 'Completed', filter: 'Completed', icon: 'check' },
  { key: 'failed', label: 'Failed', filter: 'Failed', icon: 'alert' },
] as const;
const OTHER_STATUSES = [
  ['canceled', 'Canceled', 'Canceled'], ['terminated', 'Terminated', 'Terminated'],
  ['timedout', 'Timed out', 'TimedOut'], ['continuedasnew', 'Continued as new', 'ContinuedAsNew'],
] as const;

type LoadState<T> = { state: 'loading' | 'error' } | { state: 'ready'; data: T };

function ExecutionCounts({ counts }: { counts: Record<string, number> }) {
  const { locale, t } = useI18n();
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return (
    <section className="console-panel overview-counts" aria-label={t('Temporal run counts')}>
      <header className="console-panel-head">
        <div><h2>{t('Execution status')}</h2><p>{t('Counts come from Temporal Visibility and may lag briefly.')}</p></div>
      </header>
      <div className="ov-stats">
        {HEADLINES.map(({ key, label, filter, icon }) => (
          <Link key={key} className={`ov-stat ov-stat-${key}`} to={filter ? `/operate?status=${filter}` : '/operate'}>
            <span className="ov-stat-label"><Icon name={icon} size={16} /> {t(label)}</span>
            <span className="ov-stat-val">{(key === 'total' ? total : counts[key] ?? 0).toLocaleString(locale)}</span>
          </Link>
        ))}
      </div>
      <details className="overview-breakdown">
        <summary>{t('All statuses')}</summary>
        <ul>
          {OTHER_STATUSES.map(([key, label, filter]) => (
            <li key={key}><Link to={`/operate?status=${filter}`}>{t(label)} <strong>{(counts[key] ?? 0).toLocaleString(locale)}</strong></Link></li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function RecentRuns({ runs }: { runs: TemporalExecution[] }) {
  const { locale, t } = useI18n();
  if (runs.length === 0) return <p className="overview-empty">{t('No runs found in the connected Temporal namespace.')}</p>;
  const now = Date.now();
  return (
    <ul className="ov-recent-list">
      {runs.map((run) => {
        const title = run.workflowName ?? run.workflowId;
        const href = temporalRunHref(run);
        const status = run.runState === 'waiting' ? 'waiting' : run.status;
        return (
          <li className="ov-recent-row" key={JSON.stringify([run.workflowId, run.runId])}>
            <span className="console-icon" aria-hidden="true"><Icon name={run.metisWorkflowId ? 'workflow' : 'play'} size={15} /></span>
            <div className="ov-run-identity">
              {href ? <Link className="ov-recent-name" to={href} state={{ from: '/' }} title={run.workflowId}>{title}</Link>
                : <span className="ov-recent-name" title={run.workflowId}>{title}</span>}
              <span className="ov-run-type" title={`${run.type} · ${run.runId}`}>
                {run.source === 'metis' || run.metisWorkflowId ? 'Metis' : t('Native Temporal')}{run.type && ` · ${run.type}`}
                <span className="mono"> · {run.runId.slice(0, 8)}</span>
              </span>
            </div>
            <div className="ov-run-end">
              <span className={`status status-${status}`}>{statusText(status, t)}</span>
              {run.startTime && <time dateTime={run.startTime} title={run.startTime}>{timeAgo(run.startTime, now, locale)}</time>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function QueueCard({ queue }: { queue: OperateSummary['queue'] | undefined }) {
  const { t } = useI18n();
  let label: Message = 'Worker status unavailable';
  let health = 'unknown';
  const pollers = queue?.pollers.length ?? 0;
  if (queue) {
    health = pollers > 0 ? 'ok' : 'no-pollers';
    label = pollers === 1 ? '{count} active poller' : '{count} active pollers';
    if (!pollers) label = 'No pollers for this queue';
  }
  return (
    <section className="console-panel overview-queue" aria-labelledby="overview-queue">
      <header className="console-panel-head"><h2 id="overview-queue">{t('Metis task queue')}</h2><Icon name="computer" size={16} /></header>
      <div className="queue-body">
        {queue && <span className="mono">{queue.taskQueue}</span>}
        <p className="queue-health" data-health={health}>
          <Icon name={pollers ? 'check' : 'info'} size={15} /> {t(label, { count: pollers })}
        </p>
        {queue?.backlogCount !== undefined && <p>{t('{count} queued', { count: queue.backlogCount })}</p>}
        <p className="queue-scope">{t('Only the configured Metis queue is monitored here.')}</p>
      </div>
    </section>
  );
}

function QuickAccess() {
  const { t } = useI18n();
  const temporal = temporalWebUiHref();
  return (
    <section className="console-panel quick-access" aria-labelledby="quick-access">
      <header className="console-panel-head"><h2 id="quick-access">{t('Quick access')}</h2></header>
      <Link to="/workflows" className="quick-row"><span className="console-icon"><Icon name="workflow" /></span>
        <span><strong>{t('Workflows')}</strong><small>{t('Create or edit Metis workflow definitions.')}</small></span><Icon name="chevron" size={15} />
      </Link>
      <Link to="/reviews" className="quick-row"><span className="console-icon"><Icon name="stamp" /></span>
        <span><strong>{t('Reviews')}</strong><small>{t('Decide requests waiting for a Metis approval.')}</small></span><Icon name="chevron" size={15} />
      </Link>
      {temporal && <a href={temporal} target="_blank" rel="noreferrer" className="quick-row"><span className="console-icon"><Icon name="globe" /></span>
        <span><strong>{t('Temporal Web UI')}</strong><small>{t('Inspect the full history or manage Temporal resources there.')}</small></span><Icon name="external" size={14} />
      </a>}
    </section>
  );
}

export function Overview() {
  const { t } = useI18n();
  const [summary, setSummary] = useState<LoadState<OperateSummary>>({ state: 'loading' });
  const [runs, setRuns] = useState<LoadState<TemporalExecution[]>>({ state: 'loading' });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    // Each request can fail independently: a metrics error must not hide runs.
    getOperateSummary().then(
      (data) => { if (active) setSummary({ state: 'ready', data }); },
      () => { if (active) setSummary({ state: 'error' }); },
    );
    listTemporalExecutions({ limit: RECENT_LIMIT }).then(
      ({ items }) => { if (active) setRuns({ state: 'ready', data: items }); },
      () => { if (active) setRuns({ state: 'error' }); },
    );
    return () => { active = false; };
  }, [refresh]);

  const stats = summary.state === 'ready' ? summary.data : undefined;
  const counts = stats?.counts;

  return (
    <main className="shell-main ov-page console-page" aria-label={t('Overview')}>
      <ConsoleHeader area={t('Workspace')} icon="grid" title={t('Temporal Overview')}
        description={t('Monitor the connected namespace. Build definitions in Metis or inspect runs started in either system.')}
      >
        {stats?.namespace && <span className="namespace-tag" title={t('Connected namespace')}><Icon name="database" size={14} /><span className="mono">{stats.namespace}</span></span>}
        <button type="button" className="btn btn-icon" aria-label={t('Refresh')} title={t('Refresh')} onClick={() => {
          setSummary({ state: 'loading' });
          setRuns({ state: 'loading' });
          setRefresh((n) => n + 1);
        }}>
          <Icon name="refresh" size={16} />
        </button>
      </ConsoleHeader>

      {summary.state === 'loading' && <p role="status">{t('Loading Temporal counts…')}</p>}
      {summary.state === 'error' && <p role="alert" className="run-error">{t('Could not load Temporal counts.')}</p>}
      {summary.state === 'ready' && !counts && <p className="ov-muted">{t('Temporal counts are unavailable.')}</p>}
      {counts && <ExecutionCounts counts={counts} />}
      <div className="overview-grid">
        <section className="console-panel overview-recent" aria-labelledby="ov-recent-h">
          <header className="console-panel-head">
            <h2 id="ov-recent-h">{t('Recent runs')}</h2>
            <Link className="console-text-link" to="/operate">{t('View all runs')} <Icon name="chevron" size={14} /></Link>
          </header>
          {runs.state === 'loading' && <p role="status" className="overview-empty">{t('Loading recent Temporal runs…')}</p>}
          {runs.state === 'error' && <p role="alert" className="run-error overview-empty">{t('Could not load recent Temporal runs.')}</p>}
          {runs.state === 'ready' && <RecentRuns runs={runs.data} />}
        </section>
        <div className="overview-aside"><QueueCard queue={stats?.queue} /><QuickAccess /></div>
      </div>
    </main>
  );
}
