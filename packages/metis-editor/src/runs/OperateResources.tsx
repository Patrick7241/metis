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
import { useI18n, statusText } from '../i18n.js';
import { Icon } from '../ui/Icon.js';
import type { api } from '../api.js';
import type { OperateSummary } from './temporal-api.js';
import { UpcomingSection } from './UpcomingSection.js';

export type ScheduleRow = Awaited<ReturnType<typeof api.operateSchedules>>['items'][number];

export function OperateSummaryStrip({ summary }: { summary?: OperateSummary }) {
  const { locale, t } = useI18n();
  const { counts, queue } = summary ?? {};
  const pollers = queue?.pollers.length ?? 0;
  const healthy = pollers > 0;
  const healthClass = healthy ? 'op-ok' : 'op-down';
  return (
    <section className="operate-counts" aria-label={t('Run counts')}>
      {['running', 'completed', 'failed', 'terminated'].map((key) => (
        <div className={`op-count op-${key}`} key={key}>
          <span className="op-count-value">{counts ? (counts[key] ?? 0).toLocaleString(locale) : '-'}</span>
          <span className="op-count-label">{statusText(key, t)}</span>
        </div>
      ))}
      <div className={`op-count op-worker ${queue ? healthClass : ''}`} data-testid="worker-health">
        <span className="op-count-value"><Icon name={healthy ? 'check' : 'info'} size={17} />{queue ? pollers : '-'}</span>
        <span className="op-count-label">{queue ? <>{t(healthy ? 'workers polling' : 'NO WORKERS')} <span className="mono" title={queue.taskQueue}>({queue.taskQueue})</span></> : t('Worker status unavailable')}</span>
        {!!queue?.backlogCount && <span className="op-backlog">{t('{count} queued', { count: queue.backlogCount })}
          {!!queue.backlogAgeSeconds && t(', oldest {count}s', { count: queue.backlogAgeSeconds })}
        </span>}
      </div>
    </section>
  );
}

export function SchedulePanel({ rows, error, loading, busy, toggle }: {
  rows: ScheduleRow[]; error: boolean; loading: boolean; busy?: string; toggle(row: ScheduleRow): void;
}) {
  const { locale, t } = useI18n();
  const upcoming = rows.filter((row) => !row.paused).flatMap((row) => (row.nextRuns ?? []).map((when) => ({
    when, label: row.workflowName ?? row.workflowId, cron: row.cron,
  }))).sort((a, b) => a.when.localeCompare(b.when)).slice(0, 8);
  return (
    <section id="operate-schedules" aria-label={t('Schedules')} className="operate-schedules console-panel" aria-busy={loading}>
      <header className="console-panel-head"><h2>{t('Metis schedules')}</h2><Icon name="clock" size={15} /></header>
      {error && <p className="run-error overview-empty" role="alert">{t('Could not load Metis schedules.')}</p>}
      {loading && !rows.length && !error && <p className="overview-empty" role="status">{t('Loading…')}</p>}
      {!rows.length && !loading && !error && <p className="overview-empty">{t('No Metis schedules yet.')}</p>}
      {rows.length > 0 && <div className="runs-table-wrap">
        <table className="runs-table">
          <thead><tr>{(['Workflow', 'Cron', 'State', 'Next run', 'Actions'] as const).map((title) => <th key={title} scope="col">{t(title)}</th>)}</tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.scheduleId}>
              <td>{row.workflowName ?? <span className="mono">{row.workflowId}</span>}</td>
              <td className="mono">{row.cron ?? ''}</td>
              <td><span className={`status ${row.paused ? 'status-cancelled' : 'status-running'}`}>{t(row.paused ? 'paused' : 'active')}</span></td>
              <td>{row.nextRun ? new Date(row.nextRun).toLocaleString(locale) : ''}</td>
              <td className="op-actions"><button type="button" className="btn btn-sm" disabled={busy === row.scheduleId} onClick={() => toggle(row)}>{t(row.paused ? 'Resume' : 'Pause')}</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      <UpcomingSection entries={upcoming} now={Date.now()} />
    </section>
  );
}