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
 * Reviews: every run parked on a person, with the numbers that decide it.
 * The decision goes back on the run's own signal, so this page adds no
 * endpoint and no state of its own; refresh it and the truth is the runs.
 *
 * Both buttons open a confirmation carrying the values the decision turns on,
 * because approving is one click from paying an invoice and a misclick must
 * not be able to do it. It used to be a window.prompt, which was both the
 * wrong clothes and, worse, showed nothing but a title.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type TemporalExecution } from '../api.js';
import { toast } from '../toast-store.js';
import { Icon } from '../ui/Icon.js';
import { timeAgo, timeUntil } from './format.js';
import { mayDecide, reviewQueue, type ReviewItem } from './review-queue.js';
import { DecisionModal } from './DecisionModal.js';
import { listTemporalExecutions } from './temporal-api.js';
import { useI18n } from '../i18n.js';
import { ConsoleHeader } from '../ui/ConsoleHeader.js';

const POLL_MS = 15000;
const MAX_REVIEW_PAGES = 10;

/** The empty state. It used to pitch an upgrade when the sign-off gate was the
 *  paid capability; the gate is part of the product now, so an empty queue
 *  means exactly one thing: nothing is waiting. */
function EmptyQueue() {
  const { t } = useI18n();
  return (
    <div className="conn-empty">
      <div className="conn-empty-mark" aria-hidden="true">
        <Icon name="stamp" size={28} />
      </div>
      <h2>{t('Nothing to review')}</h2>
      <p>
        {t('When a run reaches an approval step it parks here with everything you need to decide.')}
      </p>
      {/* An empty queue and a broken page look identical, and a tester read this
          one as broken. Saying what has to happen first is the difference. */}
      <p className="conn-empty-hint">
        {t('Nothing is waiting yet. Add an Approval step to a workflow and run it, and it will appear here. By default only an admin can decide - change “Who may approve” on the step to let editors in.')}
      </p>
    </div>
  );
}

export function ReviewQueuePage() {
  const { locale, t } = useI18n();
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [role, setRole] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const request = useRef(0);
  // The decision being confirmed, if any. Held here rather than in the row so
  // a poll refreshing the list cannot pull the dialog out from under someone
  // mid-sentence.
  const [pending, setPending] = useState<{ item: ReviewItem; decision: 'approved' | 'rejected' }>();

  const load = useCallback(async () => {
    const attempt = ++request.current;
    try {
      // Running runs only: a parked approval is by definition still running.
      const results = new Map<string, TemporalExecution>();
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let index = 0; index < MAX_REVIEW_PAGES; index++) {
        const page = await listTemporalExecutions({ status: 'Running', cursor });
        if (attempt !== request.current) return;
        for (const row of page.items) if (row.metisWorkflowId) results.set(row.workflowId, row);
        cursor = page.cursor;
        if (!cursor || seen.has(cursor)) break;
        seen.add(cursor);
      }
      setHasMore(!!cursor);
      setItems(reviewQueue([...results.values()]));
      setError(false);
    } catch {
      if (attempt === request.current) setError(true);
    } finally {
      if (attempt === request.current) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    api
      .me()
      .then((session) => setRole(session.role))
      .catch(() => undefined);
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    return () => { request.current++; clearInterval(timer); };
  }, [load]);

  const decide = async (item: ReviewItem, decision: 'approved' | 'rejected', reason: string) => {
    setBusy(item.signalType);
    try {
      // The approver is NOT sent from here: the server stamps the session on
      // the signal, so the run's audit line cannot be dressed up by a client.
      await api.signalExecution(item.executionId, item.signalType, { decision, reason });
      toast.success(t(decision === 'approved' ? 'Approved' : 'Rejected'));
      setPending(undefined);
      await load();
    } catch {
      toast.error(t('That decision did not go through'));
    } finally {
      setBusy(undefined);
    }
  };

  const now = Date.now();

  return (
    <main className="shell-main review-page console-page" aria-label={t('Reviews')}>
      <ConsoleHeader area={t('Operations')} icon="stamp" title={t('Reviews')}
        description={t('Decide requests waiting on a Metis Approval step. For a native Temporal request, open its specific run in the Run explorer.')}>
        <Link to="/operate?status=Running" className="btn">{t('Run explorer')} <Icon name="chevron" size={14} /></Link>
        <button type="button" className="btn" onClick={() => void load()}>
          <Icon name="refresh" size={14} /> {t('Refresh')}
        </button>
      </ConsoleHeader>

      {error && (
        <p role="alert" className="run-error">
          {t('Could not reach the runs.')}
        </p>
      )}

      {!loaded && <p className="overview-empty" role="status">{t('Loading…')}</p>}
      {hasMore && <p role="status" className="console-panel-hint">{t('This queue shows approvals from the first 500 active runs. Search by ID in the Run explorer for older runs.')}</p>}
      {loaded && !error && !hasMore && items.length === 0 && <EmptyQueue />}

      {items.length > 0 && (
        <section className="console-panel approval-panel" aria-label={t('Waiting for a decision')}>
          <header className="console-panel-head">
            <h2>{t('Waiting for a decision')}</h2>
            <span className="status status-waiting">{t('{count} awaiting review', { count: items.length.toLocaleString(locale) })}</span>
          </header>
          <div className="runs-table-wrap approval-table">
            <table className="runs-table">
              <thead>
                <tr>
                  <th>{t('Decision')}</th>
                  <th>{t('Run')}</th>
                  <th>{t('Waiting')}</th>
                  <th>{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const allowed = mayDecide(item, role);
                  const requiredRole = t('Needs the {role} role', { role: item.approverRole ?? 'admin' });
                  return (
                    <tr key={`${item.executionId}-${item.signalType}`}>
                      <td className="runs-cell-run review-decision">
                        <span className="review-title">
                          {item.title}
                          {item.escalated && <span className="status status-waiting">{t('escalated')}</span>}
                        </span>
                        <dl className="review-fields">
                          {item.fields.map((field) => (
                            <div key={field.label}>
                              <dt>{field.label}</dt>
                              <dd>{field.value}</dd>
                            </div>
                          ))}
                        </dl>
                        {item.refused && <span className="runs-sub">{item.refused}</span>}
                      </td>
                      <td className="review-run">
                        <Link
                          to={`/executions/${encodeURIComponent(item.executionId)}`}
                          state={{ from: '/reviews' }}
                        >
                          {item.workflowName}
                        </Link>
                        <span className="runs-sub mono">{item.executionId}</span>
                      </td>
                      <td className="review-wait" title={item.startTime}>
                        {timeAgo(item.startTime, now, locale)}
                        {item.until && (
                          <span className="runs-sub">{t('decide {time}', { time: timeUntil(item.until, now, locale) })}</span>
                        )}
                      </td>
                      <td className="op-actions review-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={!allowed || busy === item.signalType}
                          title={allowed ? t('Approve and continue the run') : requiredRole}
                          onClick={() => setPending({ item, decision: 'approved' })}
                        >
                          {t('Approve')}
                        </button>
                        {/* Plain, like every other row action on Operate. It
                            wore kv-remove, a 28px icon button, which squashed
                            the word out of its own chrome. The destructive
                            weight belongs on the dialog's confirm, not on the
                            button that only opens it. */}
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!allowed || busy === item.signalType}
                          title={allowed ? t('Reject: the run takes its rejected branch') : requiredRole}
                          onClick={() => setPending({ item, decision: 'rejected' })}
                        >
                          {t('Reject')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {pending && (
        <DecisionModal
          item={pending.item}
          decision={pending.decision}
          busy={busy === pending.item.signalType}
          onCancel={() => setPending(undefined)}
          onConfirm={(reason) => void decide(pending.item, pending.decision, reason)}
        />
      )}
    </main>
  );
}
