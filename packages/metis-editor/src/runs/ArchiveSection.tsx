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

/**
 * The Archive: runs Temporal's visibility has forgotten but Metis still
 * remembers (the store outlives the dev server's retention). Detail pages are
 * store-backed, so archived runs stay fully inspectable - no operator levers,
 * though: Temporal no longer has their history.
 *
 * The route returns `retentionDays`, which IS enforced now (the store prunes
 * closed runs past it), but it is absent on the default install because
 * retention is opt-in - so the copy below still promises no window.
 */
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api } from '../api.js';
import { durationBetween, timeAgo } from './format.js';
import { statusText, useI18n } from '../i18n.js';

type ArchiveRow = Awaited<ReturnType<typeof api.executionArchive>>['items'][number];

export function ArchiveSection() {
  const { locale, t } = useI18n();
  const location = useLocation();
  const [result, setResult] = useState<{ rows: ArchiveRow[]; limited?: boolean }>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const { items, limited } = await api.executionArchive();
      setResult({ rows: items, limited });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  const now = Date.now();
  return (
    <section aria-label={t('Archive')} className="operate-archive console-panel" aria-busy={loading}>
      <header className="console-panel-head">
        <div><h2>{t('Metis archive')}</h2><p>{t('Stored Metis runs no longer returned by Temporal Visibility. This is not Temporal Archive.')}</p></div>
        <button type="button" className="btn btn-sm" disabled={loading} onClick={() => void load()}>{t(!result ? 'Check archive' : 'Refresh')}</button>
      </header>
      {loading && <p role="status" className="console-panel-hint">{t('Checking Temporal Visibility…')}</p>}
      {failed && <p role="alert" className="run-error console-panel-hint">{t('Could not verify which runs are no longer visible in Temporal.')}</p>}
      {result?.limited && <p className="console-panel-hint">{t('The archive check covers the latest 100 stored Metis runs.')}</p>}
      {!loading && !failed && result?.rows.length === 0 && <p className="overview-empty">{t('No archived runs found in this check.')}</p>}
      {!!result?.rows.length && <div className="runs-table-wrap">
        <table className="runs-table">
          <thead>
            <tr>
              <th>{t('Run')}</th>
              <th>{t('Status')}</th>
              <th>{t('Started')}</th>
              <th>{t('Took')}</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.executionId}>
                <td className="runs-cell-run">
                  <Link to={`/executions/${encodeURIComponent(row.executionId)}`} state={{ from: location.pathname + location.search, fromState: location.state }}>
                    {row.workflowName ?? row.executionId}
                  </Link>
                  <span className="runs-sub mono">
                    {row.executionId}
                    {row.definitionVersion !== undefined && (
                      <span className="ver-chip">v{row.definitionVersion}·c{row.definitionChangeset ?? 0}</span>
                    )}
                  </span>
                </td>
                <td>
                  <span className={`status status-${row.status}`}>{statusText(row.status, t)}</span>
                </td>
                <td title={row.startTime}>{timeAgo(row.startTime, now, locale)}</td>
                <td>{durationBetween(row.startTime, row.endTime, locale) ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </section>
  );
}
