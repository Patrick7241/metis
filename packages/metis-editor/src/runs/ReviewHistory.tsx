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
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, request } from '../api.js';
import { useI18n } from '../i18n.js';

interface ApprovalDecision {
  executionId: string;
  workflowName?: string;
  nodeId: string;
  sequence: number;
  title?: string;
  decision: 'approved' | 'rejected';
  actor?: string;
  reason?: string;
  expired: boolean;
  at: string;
}

type HistoryPage = { items: ApprovalDecision[]; cursor?: string };
const decisionKey = (item: ApprovalDecision) => JSON.stringify([item.executionId, item.sequence]);
const decisionLabel = { approved: 'Approved', rejected: 'Rejected' } as const;

export function reviewHistoryUrl(executionId?: string): string {
  const search = new URLSearchParams({ view: 'history' });
  if (executionId) search.set('executionId', executionId);
  return `/reviews?${search}`;
}

export function ReviewHistory({ executionId, refreshing, awaiting }: {
  executionId?: string;
  refreshing: string;
  awaiting: boolean;
}) {
  const { t, locale } = useI18n();
  const [page, setPage] = useState<HistoryPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'missing' | 'failed'>();
  const version = useRef(0);

  const load = useCallback(async (cursor?: string) => {
    const attempt = ++version.current;
    setBusy(true);
    setError(undefined);
    const search = new URLSearchParams();
    if (executionId) search.set('executionId', executionId);
    if (cursor) search.set('cursor', cursor);
    try {
      const result = await request<HistoryPage>('GET', `/api/reviews/history?${search}`);
      if (attempt !== version.current) return;
      setPage((previous) => {
        if (!cursor || !previous) return result;
        const byKey = new Map([...previous.items, ...result.items].map((item) => [decisionKey(item), item]));
        return { ...result, items: [...byKey.values()].sort((a, b) => b.at.localeCompare(a.at)) };
      });
    } catch (cause) {
      if (attempt === version.current) setError(cause instanceof ApiError && cause.status === 404 ? 'missing' : 'failed');
    } finally {
      if (attempt === version.current) setBusy(false);
    }
  }, [executionId]);

  useEffect(() => {
    void load();
    return () => { version.current++; };
  }, [load, refreshing]);

  return (
    <section className="console-panel approval-panel" aria-label={t('Approval history')}>
      <header className="console-panel-head">
        <div>
          <h2>{t(executionId ? 'Approval history for this run' : 'Approval history')}</h2>
          <p>{executionId ?? t('Decisions from stored run logs, starting with the most recently started runs.')}</p>
        </div>
        {executionId && <Link className="btn btn-sm" to={reviewHistoryUrl()}>{t('All approval history')}</Link>}
      </header>
      {awaiting && <p className="console-panel-hint review-history-message" role="status">{t('Waiting for workflow confirmation')}</p>}
      {error && <p className="run-error review-history-message" role="alert">{t(error === 'missing' ? 'No stored detail for this run.' : 'Could not load approval history.')}</p>}
      {!page && !error && <p className="console-panel-hint review-history-message" role="status">{t('Loading…')}</p>}
      {page && page.items.length === 0 && !awaiting && !error && (
        <p className="console-panel-hint review-history-message">{t(page.cursor ? 'No decisions in these runs yet.' : 'No approval decisions recorded yet.')}</p>
      )}
      {!!page?.items.length && (
        <div className="runs-table-wrap approval-table review-history-table">
          <table className="runs-table">
            <thead>
              <tr>
                <th scope="col">{t('Approval request')}</th>
                <th scope="col">{t('Decision')}</th>
                <th scope="col">{t('Approved or rejected by')}</th>
                <th scope="col">{t('When')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => (
                <tr key={decisionKey(item)}>
                  <td className="review-decision">
                    <strong className="review-title">{item.title ?? item.nodeId}</strong>
                    <Link to={`/executions/${encodeURIComponent(item.executionId)}`} state={{ from: reviewHistoryUrl(executionId) }}>
                      {item.workflowName ?? item.executionId}
                    </Link>
                    {item.workflowName && <span className="runs-sub mono">{item.executionId}</span>}
                  </td>
                  <td className="review-outcome">
                    <span className={`status status-${item.decision === 'approved' ? 'completed' : 'failed'}`}>
                      {t(item.expired ? 'Rejected on timeout' : decisionLabel[item.decision])}
                    </span>
                    {item.reason && <span className="runs-sub review-reason">{item.reason}</span>}
                  </td>
                  <td>{item.expired ? t('System') : item.actor}</td>
                  <td className="review-wait"><time dateTime={item.at}>{new Date(item.at).toLocaleString(locale)}</time></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page?.cursor && (
        <footer className="console-panel-foot">
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void load(page.cursor)}>
            {t(busy ? 'Loading…' : 'Load earlier runs')}
          </button>
        </footer>
      )}
    </section>
  );
}