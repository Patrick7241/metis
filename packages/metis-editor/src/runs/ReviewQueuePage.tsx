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
 * Reviews: the live queue of parked runs and a history of recorded verdicts.
 * Sending a signal starts the decision; only the run can confirm it.
 *
 * Both buttons open a confirmation carrying the values the decision turns on,
 * because approving is one click from paying an invoice and a misclick must
 * not be able to do it. It used to be a window.prompt, which was both the
 * wrong clothes and, worse, showed nothing but a title.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError, type TemporalExecution } from '../api.js';
import { toast } from '../toast-store.js';
import { Icon } from '../ui/Icon.js';
import { timeAgo, timeUntil } from './format.js';
import { mayDecide, reviewKey, reviewQueue, type ReviewItem } from './review-queue.js';
import { DecisionModal } from './DecisionModal.js';
import { ReviewHistory, reviewHistoryUrl } from './ReviewHistory.js';
import { decideNativeApproval, listTemporalExecutions, nativeRunHref } from './temporal-api.js';
import { useI18n } from '../i18n.js';
import { ConsoleHeader } from '../ui/ConsoleHeader.js';

const POLL_MS = 15000;
const CONFIRM_POLL_MS = 1200;
const CONFIRM_WINDOW_MS = 12000;
const MAX_REVIEW_PAGES = 10;
type Decision = 'approved' | 'rejected';

function reviewRunHref(item: ReviewItem) {
  return item.native
    ? nativeRunHref(item.executionId, item.runId)
    : `/executions/${encodeURIComponent(item.executionId)}`;
}

function includeReviewRows(results: Map<string, TemporalExecution>, rows: TemporalExecution[]) {
  for (const row of rows) {
    if (row.metisWorkflowId) results.set(row.workflowId, row);
    else if (row.source === 'native' && row.nativeApproval !== undefined) {
      results.set(JSON.stringify([row.workflowId, row.runId]), row);
    }
  }
}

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
        {t('When a Metis approval or a connected native approval is waiting, you can decide here.')}
      </p>
      {/* An empty queue and a broken page look identical, and a tester read this
          one as broken. Saying what has to happen first is the difference. */}
      <p className="conn-empty-hint">
        {t('Nothing is waiting yet. Add an Approval step to a workflow and run it, and it will appear here. By default only an admin can decide - change “Who may approve” on the step to let editors in.')}
      </p>
    </div>
  );
}

function QueueStatus({ loaded, error, limited, empty }: { loaded: boolean; error: boolean; limited: boolean; empty: boolean }) {
  const { t } = useI18n();
  if (error) return <p role="alert" className="run-error">{t('Could not reach the runs.')}</p>;
  if (!loaded) return <p className="overview-empty" role="status">{t('Loading…')}</p>;
  if (limited) return <p role="status" className="console-panel-hint">{t('This queue shows approvals from the first 500 active runs. Search by ID in the Run explorer for older runs.')}</p>;
  return empty ? <EmptyQueue /> : null;
}

function PendingApprovalActions({ item, role, submitted, busy, onDecision }: {
  item: ReviewItem;
  role?: string;
  submitted: boolean;
  busy: boolean;
  onDecision(item: ReviewItem, decision: Decision): void;
}) {
  const { t } = useI18n();
  if (submitted) return <span className="status status-waiting" role="status">{t('Waiting for workflow confirmation')}</span>;
  if (item.unavailable) return <span className="runs-sub">{t('Could not check the native approval. Will retry.')}</span>;
  const allowed = mayDecide(item, role);
  const requiredRole = t(item.approverRole?.toLowerCase() === 'editor'
    ? 'An editor or admin must decide' : 'An admin must decide');
  return (
    <>
      <button
        type="button" className="btn btn-sm btn-primary" disabled={!allowed || busy}
        title={allowed ? t('Approve and continue the run') : requiredRole}
        onClick={() => onDecision(item, 'approved')}
      >{t('Approve')}</button>
      <button
        type="button" className="btn btn-sm" disabled={!allowed || busy}
        title={allowed ? t('Reject: the run takes its rejected branch') : requiredRole}
        onClick={() => onDecision(item, 'rejected')}
      >{t('Reject')}</button>
      {!allowed && role && <span className="runs-sub">{requiredRole}</span>}
    </>
  );
}

function PendingApprovalTable({ items, role, submitted, waitingCount, busy, onDecision }: {
  items: ReviewItem[];
  role?: string;
  submitted: ReadonlySet<string>;
  waitingCount: number;
  busy: boolean;
  onDecision(item: ReviewItem, decision: Decision): void;
}) {
  const { locale, t } = useI18n();
  const now = Date.now();
  const heading = t('Waiting for a decision');
  return (
    <section className="console-panel approval-panel" aria-label={heading}>
      <header className="console-panel-head">
        <h2>{heading}</h2>
        <span className="status status-waiting">{t('{count} awaiting review', { count: waitingCount.toLocaleString(locale) })}</span>
      </header>
      <div className="runs-table-wrap approval-table">
        <table className="runs-table">
          <thead>
            <tr>
              <th scope="col">{t('Approval request')}</th>
              <th scope="col">{t('Run')}</th>
              <th scope="col">{t('Waiting')}</th>
              <th scope="col">{t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const key = reviewKey(item);
              return (
                <tr key={key}>
                  <td className="runs-cell-run review-decision">
                    <span className="review-title">
                      {item.title}
                      {item.escalated && <span className="status status-waiting">{t('escalated')}</span>}
                    </span>
                    {item.fields.length > 0 && (
                      <dl className="review-fields">
                        {item.fields.map((field) => <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}
                      </dl>
                    )}
                    {item.refused && <span className="runs-sub">{item.refused}</span>}
                  </td>
                  <td className="review-run">
                    <Link to={reviewRunHref(item)} state={{ from: '/reviews' }}>{item.workflowName}</Link>
                    {item.native && <span className="runs-sub">{t('Native Temporal')}</span>}
                    <span className="runs-sub mono">{item.executionId}</span>
                  </td>
                  <td className="review-wait" title={item.waitingSince}>
                    {timeAgo(item.waitingSince, now, locale)}
                    {item.until && (
                      <span className="runs-sub">{t('decide {time}', { time: timeUntil(item.until, now, locale) })}</span>
                    )}
                  </td>
                  <td className="op-actions review-actions">
                    <PendingApprovalActions item={item} role={role} submitted={submitted.has(key)} busy={busy} onDecision={onDecision} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReviewNavigation({ history, waitingCount }: { history: boolean; waitingCount?: number }) {
  const { locale, t } = useI18n();
  return (
    <nav className="conn-tabs review-nav" aria-label={t('Review views')}>
      <Link to="/reviews" className={`conn-tab${history ? '' : ' active'}`} aria-current={history ? undefined : 'page'}>
        {t('Pending approvals')}
        {waitingCount !== undefined && <span className="conn-tab-count">{waitingCount.toLocaleString(locale)}</span>}
      </Link>
      <Link to={reviewHistoryUrl()} className={`conn-tab${history ? ' active' : ''}`} aria-current={history ? 'page' : undefined}>
        {t('Approval history')}
      </Link>
    </nav>
  );
}

export function ReviewQueuePage() {
  const { t } = useI18n();
  const [search] = useSearchParams();
  const history = search.get('view') === 'history';
  const historyRun = search.get('executionId') || undefined;
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [role, setRole] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nativeStatusUnavailable, setNativeStatusUnavailable] = useState(false);
  const previousItems = useRef<ReviewItem[]>([]);
  const [submitted, setSubmitted] = useState<ReadonlySet<string>>(new Set());
  const [lastSubmission, setLastSubmission] = useState<{ item: ReviewItem; at: number }>();
  const [decisionError, setDecisionError] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const historyLink = useRef<HTMLAnchorElement>(null);
  const checking = submitted.size > 0;
  const request = useRef(0);
  // The decision being confirmed, if any. Held here rather than in the row so
  // a poll refreshing the list cannot pull the dialog out from under someone
  // mid-sentence.
  const [pending, setPending] = useState<{ item: ReviewItem; decision: Decision }>();

  const load = useCallback(async () => {
    const attempt = ++request.current;
    try {
      // Running runs only: a parked approval is by definition still running.
      const results = new Map<string, TemporalExecution>();
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let index = 0; index < MAX_REVIEW_PAGES; index++) {
        const page = await listTemporalExecutions({ status: 'Running', cursor, includeNativeApprovals: true });
        if (attempt !== request.current) return;
        includeReviewRows(results, page.items);
        cursor = page.cursor;
        if (!cursor || seen.has(cursor)) break;
        seen.add(cursor);
      }
      setHasMore(!!cursor);
      const rows = [...results.values()];
      setNativeStatusUnavailable(rows.some((row) => row.nativeApproval === null));
      const queue = reviewQueue(rows, t, previousItems.current);
      previousItems.current = queue;
      const keys = new Set(queue.map(reviewKey));
      setItems(queue);
      setSubmitted((current) => {
        const remaining = [...current].filter((key) => keys.has(key));
        return remaining.length === current.size ? current : new Set(remaining);
      });
      setError(false);
    } catch {
      if (attempt === request.current) setError(true);
    } finally {
      if (attempt === request.current) setLoaded(true);
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    api
      .me()
      .then((session) => { if (active) setRole(session.role); })
      .catch(() => undefined);
    return () => { active = false; request.current++; };
  }, []);

  useEffect(() => {
    if (!history) void load();
  }, [history, load]);

  useEffect(() => {
    if (history && !checking) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const fast = checking && lastSubmission && Date.now() - lastSubmission.at < CONFIRM_WINDOW_MS;
      timer = setTimeout(async () => {
        if (!document.hidden) await load();
        if (active) schedule();
      }, fast ? CONFIRM_POLL_MS : POLL_MS);
    };
    schedule();
    return () => { active = false; clearTimeout(timer); };
  }, [history, checking, lastSubmission, load]);

  useEffect(() => {
    if (lastSubmission) historyLink.current?.focus();
  }, [lastSubmission]);

  const openDecision = (item: ReviewItem, decision: Decision) => {
    setDecisionError(false);
    setPending({ item, decision });
  };

  const decide = async (item: ReviewItem, decision: Decision, reason: string) => {
    const key = reviewKey(item);
    if (sending.current || submitted.has(key) || !items.some((row) => reviewKey(row) === key && !row.unavailable)) return;
    sending.current = true;
    setBusy(true);
    setDecisionError(false);
    try {
      // The approver is NOT sent from here: the server stamps the session on
      // the signal, so the run's audit line cannot be dressed up by a client.
      if (item.native) await decideNativeApproval(item.executionId, item.runId, decision, reason);
      else await api.signalExecution(item.executionId, item.signalType, { decision, reason });
      setSubmitted((current) => new Set([...current, key]));
      setLastSubmission({ item, at: Date.now() });
      setPending(undefined);
      toast.success(t('Decision submitted'));
      void load();
    } catch (err: unknown) {
      setDecisionError(true);
      if (item.native && err instanceof ApiError && [404, 409].includes(err.status)) void load();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const waitingCount = items.filter((item) => item.native || !submitted.has(reviewKey(item))).length;
  const lastChecking = !!lastSubmission && submitted.has(reviewKey(lastSubmission.item));

  return (
    <main className="shell-main review-page console-page" aria-label={t('Reviews')}>
      <ConsoleHeader area={t('Operations')} icon="stamp" title={t('Reviews')}
        description={t('Review requests from Metis workflows and supported native Temporal runs.')}>
        <Link to="/operate?status=Running" className="btn">{t('Run explorer')} <Icon name="chevron" size={14} /></Link>
        <button type="button" className="btn" onClick={history ? () => setHistoryRefresh((key) => key + 1) : () => void load()}>
          <Icon name="refresh" size={14} /> {t('Refresh')}
        </button>
      </ConsoleHeader>

      <ReviewNavigation history={history} waitingCount={loaded ? waitingCount : undefined} />

      {history ? (
        <ReviewHistory
          key={historyRun ?? ''}
          executionId={historyRun}
          refreshing={`${historyRefresh}:${checking}:${lastChecking}`}
          awaiting={lastChecking && !lastSubmission?.item.native && historyRun === lastSubmission?.item.executionId}
        />
      ) : (
        <>
          {lastSubmission && (
            <div className="review-notice">
              <p>{t('Decision submitted for “{title}”.', { title: lastSubmission.item.title })}</p>
              {lastSubmission.item.native
                ? <Link ref={historyLink} to={reviewRunHref(lastSubmission.item)} state={{ from: '/reviews' }}>{t('Open native run')}</Link>
                : <Link ref={historyLink} to={reviewHistoryUrl(lastSubmission.item.executionId)}>{t('View this run’s approval history')}</Link>}
            </div>
          )}
          {nativeStatusUnavailable && <p role="status" className="console-panel-hint">{t('Could not check the native approval. Will retry.')}</p>}
          <QueueStatus loaded={loaded} error={error} limited={hasMore} empty={items.length === 0 && !nativeStatusUnavailable} />
          {items.length > 0 && <PendingApprovalTable {...{ items, role, submitted, waitingCount, busy }} onDecision={openDecision} />}
        </>
      )}

      {pending && (
        <DecisionModal
          item={pending.item}
          decision={pending.decision}
          busy={busy}
          error={decisionError}
          stale={!items.some((item) => reviewKey(item) === reviewKey(pending.item))}
          unavailable={items.some((item) => reviewKey(item) === reviewKey(pending.item) && item.unavailable)}
          onCancel={() => setPending(undefined)}
          onConfirm={(reason) => void decide(pending.item, pending.decision, reason)}
        />
      )}
    </main>
  );
}
