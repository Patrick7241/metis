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
 * The execution viewer: run history and per-node logs from
 * the gateway, live status streamed over the run-status WebSocket, and
 * the raw Temporal Web UI one click away.
 */
import { Fragment, useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { api, type ExecutionSummary, type RunLog } from '../api.js';
import { statusText, useI18n } from '../i18n.js';
import { Icon } from '../ui/Icon.js';
import { RunTimeline } from './RunTimeline.js';
import { joinRoom, onWorkflowEvent, type WorkflowLiveEvent } from '../socket.js';
import { temporalWebUiHref } from './temporal-ui.js';

export function RunsPage() {
  const { workflowId } = useParams();
  return workflowId ? <WorkflowRuns key={workflowId} workflowId={workflowId} /> : null;
}

function RunPreview({ workflowId, executionId }: { workflowId: string; executionId: string }) {
  const { t } = useI18n();
  const location = useLocation();
  const [logs, setLogs] = useState<RunLog[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [live, setLive] = useState<WorkflowLiveEvent[]>([]);

  useEffect(() => onWorkflowEvent((event) => {
    if (event.workflowId === workflowId && event.executionId === executionId) {
      setLive((events) => [...events.slice(-99), event]);
    }
  }), [workflowId, executionId]);

  useEffect(() => {
    let active = true;
    api.execution(executionId).then((result) => {
      if (!active) return;
      if (result.meta.workflowId === workflowId) setLogs(result.logs);
      else setError(true);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [workflowId, executionId, attempt]);

  return <section id="workflow-run-preview" className="wf-run-preview" aria-label={t('Run detail')}>
    <Link className="btn btn-sm" to={`/executions/${encodeURIComponent(executionId)}`} state={{ from: location.pathname + location.search }}>
      {t('Open the full detail page')}
    </Link>
    {error ? <p className="run-error" role="alert">{t('Could not load this run.')}{' '}
      <button type="button" className="btn btn-sm" onClick={() => { setError(false); setAttempt((value) => value + 1); }}>{t('Retry')}</button>
    </p> : null}
    {!error && !logs && <p role="status">{t('Loading the run…')}</p>}
    {logs?.length === 0 && live.length === 0 && <p>{t('No steps have been recorded.')}</p>}
    {((logs?.length ?? 0) > 0 || live.length > 0) && <div className="timeline">
      {logs && <RunTimeline logs={logs} />}
      {live.map((event, index) => (
        <div key={`${event.name}-${event.timestamp}-${index}`} className="step live">
          <strong>{event.nodeId ?? 'run'}</strong> {event.name}{' '}
          <span className="mono">{event.timestamp}</span>
        </div>
      ))}
    </div>}
  </section>;
}

function WorkflowRuns({ workflowId }: { workflowId: string }) {
  const { locale, t } = useI18n();
  const temporalUi = temporalWebUiHref();
  const [params, setParams] = useSearchParams();
  const selected = params.get('run');
  const [runs, setRuns] = useState<ExecutionSummary[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const editHref = `/workflows/${encodeURIComponent(workflowId)}/edit`;

  useEffect(() => {
    let active = true;
    let request = 0;
    const refresh = async () => {
      const current = ++request;
      try {
        const page = await api.workflowExecutions(workflowId);
        if (active && current === request) { setRuns(page.items); setError(false); }
      } catch {
        if (active && current === request) setError(true);
      }
    };
    void refresh();
    const leave = joinRoom(`workflow:${workflowId}`);
    const off = onWorkflowEvent((event) => {
      if (event.workflowId === workflowId && event.name.startsWith('workflow.execution.')) void refresh();
    });
    return () => {
      active = false;
      off();
      leave();
    };
  }, [workflowId, attempt]);

  return (
    <main className="runs" aria-label={t('Workflow runs')}>
      <header className="page-hero">
        <div>
          <h1 className="page-title">{t('Runs')}</h1>
          <p className="page-hero-sub">
            {t('Recent runs for {name}. Select one to preview its steps.', { name: workflowId })}
          </p>
        </div>
        <Link className="btn" to={editHref}>
          <Icon name="pencil" size={14} /> {t('Open in builder')}
        </Link>
      </header>
      {error && <div className="console-notice run-error" role="alert">{t('Could not load run history.')}
        <button type="button" className="btn btn-sm" onClick={() => { setError(false); setAttempt((value) => value + 1); }}>{t('Retry')}</button>
      </div>}
      {!error && !runs && <p role="status">{t('Loading…')}</p>}
      {!error && runs?.length === 0 && (
        <div className="conn-empty">
          <div className="conn-empty-mark" aria-hidden="true">
            <Icon name="play" size={28} />
          </div>
          <h2>{t('No runs yet')}</h2>
          <p>{t('When this workflow runs, its recorded steps will appear here.')}</p>
          <Link className="btn btn-primary" to={editHref}>
            {t('Open the builder')}
          </Link>
        </div>
      )}
      {runs?.map((run) => {
        const { status } = run;
        const open = selected === run.executionId;
        return (
          <Fragment key={run.executionId}>
            <button
              type="button"
              className={`run-row${open ? ' selected' : ''}`}
              data-status={status}
              aria-expanded={open}
              aria-controls={open ? 'workflow-run-preview' : undefined}
              onClick={() => setParams(open ? {} : { run: run.executionId }, { replace: true })}
            >
              <span className={`run-dot status-${status}`} />
              <span className="rid">{run.executionId}</span>
              {run.degraded ? (
                <span
                  className="mini-degraded"
                  role="img"
                  aria-label={t('One step ran on this computer instead of the cloud')}
                  title={t('One step ran on this computer instead of the cloud')}
                >
                  <Icon name="cloud-off" size={14} />
                </span>
              ) : (
                <span className="mini-slot" />
              )}
              <span className="when">{run.startTime && new Date(run.startTime).toLocaleString(locale)}</span>
              <span className={`run-status ${status}`}>{statusText(status, t).toUpperCase()}</span>
            </button>
            {open && <RunPreview workflowId={workflowId} executionId={run.executionId} />}
          </Fragment>
        );
      })}

      {temporalUi && <p className="temporal-row">
        <a className="temporal-link" href={temporalUi} target="_blank" rel="noreferrer">
          {t('Open the raw Temporal view')}
        </a>
      </p>}
    </main>
  );
}
