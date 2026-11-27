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
import { Link } from 'react-router';
import type { TemporalExecution } from '../api.js';
import { statusText, useI18n } from '../i18n.js';
import { toast } from '../toast-store.js';
import { Icon } from '../ui/Icon.js';
import { durationBetween, timeAgo } from './format.js';
import { temporalRunHref } from './temporal-api.js';
import { temporalWebUiHref } from './temporal-ui.js';

export const METIS_RUN_ACTIONS = { cancel: 'Cancel', terminate: 'Terminate', reset: 'Reset' } as const;
export type MetisRunAction = keyof typeof METIS_RUN_ACTIONS;
type Actions = {
  nativeBusy: boolean;
  stop(action: 'cancel' | 'terminate', row: TemporalExecution): void;
  busy: string | undefined;
  act(action: MetisRunAction, row: TemporalExecution): void;
};

function RunActions({ row, nativeBusy, busy, stop, act }: Actions & { row: TemporalExecution }) {
  const { t } = useI18n();
  if (row.nativeActionsAvailable) return (
    <>
      <button type="button" className="btn btn-sm" disabled={nativeBusy} onClick={() => stop('cancel', row)}>{t('Cancel')}</button>
      <button type="button" className="btn btn-sm btn-danger-ghost" disabled={nativeBusy} onClick={() => stop('terminate', row)}>{t('Terminate')}</button>
    </>
  );
  if (!row.metisWorkflowId || row.metisActionsAvailable === false || !row.runId) return null;
  const disabled = busy === row.workflowId;
  return (
    <>
      {(row.temporalStatus ?? row.status) === 'running' && (
        <>
          <button type="button" className="btn btn-sm" disabled={disabled} onClick={() => act('cancel', row)}
            title={t('Graceful stop: the run finalises its own state')}>{t('Cancel')}</button>
          <button type="button" className="btn btn-sm btn-danger-ghost" disabled={disabled} onClick={() => act('terminate', row)}
            title={t('Hard stop: the workflow gets no say')}>{t('Terminate')}</button>
        </>
      )}
      <button type="button" className="btn btn-sm" disabled={disabled} onClick={() => act('reset', row)}
        title={t('Re-run from the first workflow task')}>{t('Reset')}</button>
    </>
  );
}

function RunLocation({ row }: { row: TemporalExecution }) {
  const { locale, t } = useI18n();
  if (row.runState === 'waiting') {
    if (row.waitingOn?.signalType) return <span className="runs-sub">{t('waiting for signal: {name}', { name: row.waitingOn.signalType })}</span>;
    if (row.waitingOn?.until) return <span className="runs-sub">{t('waiting until {time}', { time: new Date(row.waitingOn.until).toLocaleTimeString(locale) })}</span>;
    return <span className="runs-sub">{t('waiting for an outside event')}</span>;
  }
  if (row.atNode) return <span className="runs-sub">{t('at {node}', { node: row.atNode })}</span>;
  return null;
}

export function RunResults({ rows, actions, returnState, unfiltered, namespace, showWorkflowsLink }: {
  rows: TemporalExecution[];
  actions: Actions;
  returnState: { from: string; fromState: unknown };
  unfiltered: boolean;
  namespace?: string;
  showWorkflowsLink: boolean;
}) {
  const { locale, t } = useI18n();
  const now = Date.now();
  const copyRun = async (id: string) => {
    try { await navigator.clipboard.writeText(id); toast.info(t('Run ID copied')); }
    catch { toast.error(t('Could not copy Run ID.')); }
  };
  if (!rows.length && unfiltered) return (
    <div className="console-empty">
      <span className="console-icon" aria-hidden="true"><Icon name="clock" size={24} /></span>
      <h3>{t('No runs yet')}</h3><p>{t('Run a workflow and every step of it lands here, ready to inspect.')}</p>
      {showWorkflowsLink && <Link className="btn btn-primary" to="/workflows">{t('Go to workflows')}</Link>}
    </div>
  );
  return (
    <div className="runs-table-wrap run-explorer-table">
      <table className="runs-table">
        <thead>
          <tr>{(['Run', 'Status', 'Started', 'Took', 'Actions'] as const).map((head) => <th key={head} scope="col">{t(head)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const href = temporalRunHref(row);
            const name = row.workflowName ?? row.workflowId;
            const status = row.runState === 'waiting' ? 'waiting' : row.status;
            const managed = row.source === 'metis' || !!row.metisWorkflowId;
            const exactHistory = namespace && row.runId && temporalWebUiHref({ namespace, workflowId: row.workflowId, runId: row.runId });
            return (
              <tr className="run-record" key={JSON.stringify([row.workflowId, row.runId])}>
                <td className="runs-cell-run">
                  <div className="run-id-title">{href ? <Link to={href} state={returnState}>{name}</Link> : <strong>{name}</strong>}</div>
                  <span className="runs-sub run-origin">
                    <span className="run-origin-chip">{managed ? 'Metis' : t('Native Temporal')}</span>
                    <span title={row.type}>{row.type}</span>
                    {row.definitionVersion !== undefined && <span className="ver-chip">v{row.definitionVersion}·c{row.definitionChangeset ?? 0}</span>}
                  </span>
                  {name !== row.workflowId && <span className="runs-sub mono" title={row.workflowId}>{row.workflowId}</span>}
                  <span className="runs-sub runs-runid" title={row.runId}>{t('run {id}…', { id: row.runId.slice(0, 8) })}
                    <button type="button" className="copy-btn" title={t('Copy the Temporal runId')} aria-label={t('Copy runId {id}', { id: row.runId })} onClick={() => void copyRun(row.runId)}>
                      <Icon name="link" size={13} />
                    </button>
                    {exactHistory && <a className="copy-btn" href={exactHistory} target="_blank" rel="noreferrer"
                      title={t('View exact run in Temporal Web UI')} aria-label={t('View exact run in Temporal Web UI')}>
                      <Icon name="external" size={13} />
                    </a>}
                  </span>
                </td>
                <td className="run-record-status">
                  <span className={`status status-${status}`}>{statusText(status, t)}</span><RunLocation row={row} />
                  {managed && row.temporalStatus && row.temporalStatus !== row.status && <span className="runs-sub">
                    {t('Temporal: {status}', { status: statusText(row.temporalStatus, t) })}
                  </span>}
                </td>
                <td className="run-record-time" title={row.startTime}>{timeAgo(row.startTime, now, locale)}</td>
                <td className="run-record-duration">{durationBetween(row.startTime, row.closeTime, locale) ?? '-'}</td>
                <td className="op-actions run-record-actions"><RunActions row={row} {...actions} /></td>
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={5} className="help run-results-empty">{t('No matching runs on this page.')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}