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
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api.js';
import { useI18n } from '../i18n.js';
import { toast } from '../toast-store.js';
import { DecisionModal } from './DecisionModal.js';
import { nativeReviewItem, type ReviewItem } from './review-queue.js';
import { decideNativeApproval, type NativeApproval } from './temporal-api.js';

type Decision = 'approved' | 'rejected';

export function NativeApprovalPanel({ approval, workflowId, runId, onRefresh }: {
  approval: NativeApproval | null;
  workflowId: string;
  runId: string;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState<{ item: ReviewItem; decision: Decision }>();
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const item = approval && nativeReviewItem(approval, workflowId, runId, t);
  const title = t('Model configuration approval');

  const decide = async (decision: Decision, reason: string) => {
    if (!item || sending.current || submitted) return;
    sending.current = true;
    setBusy(true);
    setError(false);
    try {
      await decideNativeApproval(workflowId, runId, decision, reason);
      setSubmitted(true);
      setPending(undefined);
      toast.success(t('Decision submitted'));
      onRefresh();
    } catch (err: unknown) {
      setError(true);
      if (err instanceof ApiError && [404, 409].includes(err.status)) onRefresh();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="console-panel approval-panel" aria-label={title}>
      <header className="console-panel-head">
        <h2>{title}</h2>
        <Link to="/reviews" className="btn btn-sm">{t('Pending approvals')}</Link>
      </header>
      <div className="review-notice">
        {item && item.fields.length > 0 && (
          <dl className="review-fields">
            {item.fields.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        )}
        {submitted && <p role="status">{t('Waiting for workflow confirmation')}</p>}
        {!submitted && !item && <p role="status">{t('Could not check the native approval. Will retry.')}</p>}
        {!submitted && item && (
          <div className="op-actions review-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => { setError(false); setPending({ item, decision: 'approved' }); }}>{t('Approve')}</button>
            <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => { setError(false); setPending({ item, decision: 'rejected' }); }}>{t('Reject')}</button>
          </div>
        )}
      </div>
      {pending && <DecisionModal item={pending.item} decision={pending.decision} busy={busy} error={error} stale={false}
        unavailable={!item} onCancel={() => setPending(undefined)} onConfirm={(reason) => void decide(pending.decision, reason)} />}
    </section>
  );
}