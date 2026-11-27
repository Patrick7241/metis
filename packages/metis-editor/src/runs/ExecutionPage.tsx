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
 * One execution, drilled all the way down: status, timing, the per-node
 * timeline, its FAMILY (parent / child runs - loop iterations are real child
 * runs), pending-activity retries ("why is my run stuck"), and - when the run
 * is parked on a signal - a Send Signal form prefilled with what it waits
 * for. Deep-linkable from the Operate board (Temporal's workflowId IS the
 * Metis executionId).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { api, ApiError, type ExecutionDetail, type ExecutionInsight } from '../api.js';
import { statusText, useI18n, type Translate } from '../i18n.js';
import { Icon } from '../ui/Icon.js';
import { DegradedText } from '../builder/CloudControls.js';
import { RunTimeline } from './RunTimeline.js';

function durationOf(meta: ExecutionDetail['meta'], t: Translate): string | undefined {
  if (!meta.startTime || !meta.endTime) return undefined;
  const ms = new Date(meta.endTime).getTime() - new Date(meta.startTime).getTime();
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  return ms < 1000 ? t('{count}ms', { count: ms }) : t('{count}s', { count: (ms / 1000).toFixed(1) });
}

/** The waiting explanation + prefilled signal form for a parked run. */
function WaitingPanel({
  executionId,
  insight,
  onSignalled,
}: {
  executionId: string;
  insight: ExecutionInsight;
  onSignalled(): void;
}) {
  const { locale, t } = useI18n();
  const waitingOn = insight.whereabouts?.waitingOn;
  const [signalType, setSignalType] = useState(waitingOn?.signalType ?? '');
  const [params, setParams] = useState('{}');
  const [state, setState] = useState<'idle' | 'sending' | 'invalid' | 'failed'>('idle');
  if (insight.whereabouts?.runState !== 'waiting') return null;

  let reason = t('waiting for an outside event');
  if (waitingOn?.signalType) reason = t('waiting for signal: {name}', { name: waitingOn.signalType });
  else if (waitingOn?.until) reason = t('waiting until {time}', { time: new Date(waitingOn.until).toLocaleString(locale) });

  const send = async () => {
    let parsed: unknown = {};
    try {
      parsed = params.trim() === '' ? {} : JSON.parse(params);
    } catch {
      setState('invalid');
      return;
    }
    setState('sending');
    try {
      await api.signalExecution(executionId, signalType, parsed);
      onSignalled();
      setState('idle');
    } catch {
      setState('failed');
    }
  };

  return (
    <section className="exec-waiting" aria-label={t('Waiting')}>
      <span className="status status-waiting">{t('waiting')}</span>
      <span className="exec-waiting-reason">{reason}</span>
      {waitingOn?.signalType !== undefined || waitingOn?.until === undefined ? (
        <div className="signal-form">
          <input
            aria-label={t('Signal name')}
            value={signalType}
            placeholder={t('signal name')}
            onChange={(event) => setSignalType(event.target.value)}
          />
          <input
            aria-label={t('Signal payload (JSON)')}
            className="mono"
            value={params}
            onChange={(event) => setParams(event.target.value)}
          />
          <button type="button" className="btn btn-sm btn-primary" disabled={state === 'sending' || signalType === ''} onClick={() => void send()}>
            {t('Send signal')}
          </button>
          {state === 'invalid' && <span role="alert" className="field-error">{t('payload must be JSON')}</span>}
          {state === 'failed' && <span role="alert" className="field-error">{t('Could not send the signal. Check the run status before trying again.')}</span>}
        </div>
      ) : null}
    </section>
  );
}

export function ExecutionPage() {
  const { executionId } = useParams();
  return <ExecutionDetailPage key={executionId} executionId={executionId} />;
}

function ExecutionDetailPage({ executionId }: { executionId?: string }) {
  const { locale, t } = useI18n();
  const [detail, setDetail] = useState<ExecutionDetail>();
  const [insight, setInsight] = useState<ExecutionInsight>();
  const [error, setError] = useState<'missing' | 'failed'>();
  const [refreshKey, setRefreshKey] = useState(0);

  // Return to the list or builder that opened the detail, including its filters.
  const location = useLocation();
  const origin = location.state as { from?: string; fromState?: unknown } | null;
  const backTo = origin?.from ?? '/operate';
  const backPath = backTo.split('?')[0];
  let backLabel = t('Back to Operate');
  if (backTo === '/') backLabel = t('Back to Overview');
  else if (backPath === '/reviews') backLabel = t('Back to Reviews');
  else if (backPath === '/workflows') backLabel = t('Back to workflows');
  else if (backPath?.startsWith('/workflows/')) backLabel = t(backPath.endsWith('/edit') ? 'Back to builder' : 'Back to runs');
  const back = <Link className="btn" to={backTo} state={origin?.fromState}>{backLabel}</Link>;
  // Keep Back in the same corner before and after the detail arrives. Moving
  // it out of the loading card could land a click on View on canvas instead.
  const header = (actions?: ReactNode) => (
    <div className="page-head">
      <div>
        <h1 className="page-title">{insight?.workflowName ?? t('Run detail')}</h1>
        <p className="exec-id mono">{executionId}</p>
      </div>
      <div className="exec-actions">{actions}{back}</div>
    </div>
  );

  const refresh = () => {
    setError(undefined);
    setRefreshKey((key) => key + 1);
  };
  useEffect(() => {
    if (!executionId) return undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const fresh = await api.execution(executionId);
        if (!active) return;
        setDetail(fresh);
        const live = fresh.meta.status === 'running' || fresh.meta.status === 'waiting';
        api.executionInsight(executionId).then((result) => {
          if (active) setInsight(result);
        }).catch(() => undefined);
        if (live) timer = setTimeout(() => void load(), 3000);
      } catch (cause) {
        if (active) setError(cause instanceof ApiError && cause.status === 404 ? 'missing' : 'failed');
      }
    };
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [executionId, refreshKey]);

  const retry = <button type="button" className="btn btn-sm" onClick={refresh}>{t('Retry')}</button>;
  if (!detail) return <main className="shell-main exec-page" aria-label={t('Execution detail')}>
    {header()}
    <div className="empty-card exec-load-state">
      {error ? <p role="alert">{t(error === 'missing' ? 'No stored detail for this run.' : 'Could not load this run.')}</p>
        : <p role="status">{t('Loading…')}</p>}
      {error && retry}
    </div>
  </main>;

  const { meta, logs } = detail;
  const duration = durationOf(meta, t);
  const pending = (insight?.pendingActivities ?? []).filter((activity) => (activity.attempt ?? 0) > 1);
  const children = insight?.children ?? [];

  const download = () => {
    const blob = new Blob([JSON.stringify(detail, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${meta.executionId}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="shell-main exec-page" aria-label={t('Execution detail')}>
      {header(
        <>
          <Link
            className="btn"
            to={`/workflows/${encodeURIComponent(String(meta.workflowId))}/edit?run=${encodeURIComponent(meta.executionId)}`}
          >
            {t('View on canvas')}
          </Link>
          <button type="button" className="btn" onClick={download}>
            {t('Download JSON')}
          </button>
        </>,
      )}
      {error && <div className="console-notice run-error" role="alert">{t('Could not refresh this run. Showing the last loaded data.')}{retry}</div>}
      <div className="exec-meta">
        <span className={`status status-${meta.status}`}>{statusText(meta.status, t)}</span>
        {meta.startTime && <span>{t('Started {time}', { time: new Date(meta.startTime).toLocaleString(locale) })}</span>}
        {meta.endTime && <span>{t('Ended {time}', { time: new Date(meta.endTime).toLocaleString(locale) })}</span>}
        {duration && <span>{t('Took {duration}', { duration })}</span>}
        <span className="mono">{meta.workflowId}</span>
        {meta.definitionVersion !== undefined && (
          <span className="ver-chip" title={t('The definition version this run executed')}>
            v{meta.definitionVersion}·c{meta.definitionChangeset ?? 0}
          </span>
        )}
      </div>

      {meta.degraded && (
        <div className="degraded-banner static" role="status">
          <Icon name="cloud-off" size={16} />
          <DegradedText why={logs.find((log) => log.binding === 'local-degraded')?.degradedReason} />
          <Link
            className="btn btn-sm"
            to={`/workflows/${encodeURIComponent(String(meta.workflowId))}/edit?run=${encodeURIComponent(meta.executionId)}`}
          >
            {t('See which step')}
          </Link>
        </div>
      )}

      {!error && insight && executionId && (meta.status === 'running' || meta.status === 'waiting') && (
        <WaitingPanel key={`${executionId}:${insight.whereabouts?.waitingOn?.signalType ?? ''}`} executionId={executionId} insight={insight} onSignalled={refresh} />
      )}

      {pending.length > 0 && (
        <section className="exec-pending" aria-label={t('Pending retries')}>
          <h2 className="op-section-title">{t('Retrying steps')}</h2>
          {pending.map((activity, index) => (
            <p key={index} className="exec-pending-row">
              <span className="mono">{activity.type ?? t('Step')}</span>{' - '}
              {t(activity.maximumAttempts ? 'attempt {count} of {max}' : 'attempt {count}', { count: activity.attempt ?? 0, max: activity.maximumAttempts ?? 0 })}
              {activity.lastFailure && <span className="field-error"> {t('last failure: {error}', { error: activity.lastFailure })}</span>}
            </p>
          ))}
        </section>
      )}

      {(insight?.parentExecutionId || children.length > 0) && (
        <section className="exec-family" aria-label={t('Related runs')}>
          <h2 className="op-section-title">{t('Related runs')}</h2>
          {insight?.parentExecutionId && (
            <p className="exec-family-row">
              {t('Parent:')}{' '}
              <Link className="mono" to={`/executions/${encodeURIComponent(insight.parentExecutionId)}`}>
                {insight.parentExecutionId}
              </Link>
            </p>
          )}
          {children.map((child) => (
            <p key={child.executionId} className="exec-family-row">
              <span className={`status status-${child.status}`}>{child.status && statusText(child.status, t)}</span>{' '}
              <Link className="mono" to={`/executions/${encodeURIComponent(child.executionId)}`}>
                {child.executionId}
              </Link>
            </p>
          ))}
        </section>
      )}

      <section className="timeline" aria-label={t('Run steps')}>
        <RunTimeline logs={logs} />
      </section>
    </main>
  );
}
