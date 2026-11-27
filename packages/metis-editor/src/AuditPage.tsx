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
 * Activity: the audit trail, made visible. Who did what, to which thing,
 * when. Newest first, because the question is nearly always "what just
 * happened"; filterable by person and by kind of action for the two that
 * follow it.
 *
 * This is deliberately not the run log. The run log lives on a run and says
 * what the workflow did. This says what a PERSON did, including the things
 * that never belonged to a run: publishing, storing a credential, signing in.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, type AuditRecord } from './api.js';
import { Icon } from './ui/Icon.js';
import { useI18n, type Translate } from './i18n.js';
import { timeAgo } from './runs/format.js';

/** Group the actions into the handful of families worth filtering by. */
const FAMILIES = [
  { key: 'all', label: 'Everything' },
  { key: 'execution', label: 'Runs' },
  { key: 'workflow', label: 'Workflows' },
  { key: 'connection', label: 'Credentials' },
  { key: 'auth', label: 'Sign-ins' },
] as const;

type Family = (typeof FAMILIES)[number]['key'];

/** The action identifier stays visible as a chip. */
function describe(entry: AuditRecord, t: Translate): string {
  const detail = entry.detail ?? {};
  switch (entry.action) {
    case 'execution.cancelled':
      return detail.reason ? t('Cancelled a run: {reason}', { reason: String(detail.reason) }) : t('Cancelled a run');
    case 'execution.terminated':
      return t('Terminated a run');
    case 'execution.signalled':
      return t('Sent the signal {name}', { name: String(detail.signalType ?? '') }).trim();
    case 'workflow.created':
      return t('Created the workflow {name}', { name: String(detail.name ?? '') }).trim();
    case 'workflow.published':
      return t('Published version {version}', { version: String(detail.version ?? '') }).trim();
    case 'workflow.deleted':
      return t('Deleted a workflow');
    case 'connection.created':
      return t('Stored credentials for {service}', { service: String(detail.connectorId ?? t('a service')) });
    case 'connection.updated':
      return t(detail.materialReplaced ? 'Replaced stored credentials' : 'Renamed a connection');
    case 'connection.deleted':
      return t('Deleted a connection');
    case 'auth.login':
      return t(entry.outcome === 'denied' ? 'Sign-in rejected' : 'Signed in');
    default:
      return entry.action;
  }
}

/** A run or workflow id is worth following; everything else is just text. */
function entityLink(entry: AuditRecord) {
  if (entry.entityType === 'execution') {
    return <Link to={`/executions/${entry.entityId}`}>{entry.entityId}</Link>;
  }
  return <span className="audit-entity">{entry.entityId}</span>;
}

export function AuditPage() {
  const { locale, t } = useI18n();
  const [entries, setEntries] = useState<AuditRecord[]>();
  const [family, setFamily] = useState<Family>('all');
  const [actor, setActor] = useState('');
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const result = await api.audit({ actor: actor || undefined, limit: 200 });
      setEntries(result.items);
      setError(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [actor]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    if (!entries) return undefined;
    if (family === 'all') return entries;
    return entries.filter((entry) => entry.action.startsWith(family));
  }, [entries, family]);

  const actors = useMemo(
    () => [...new Set((entries ?? []).map((entry) => entry.actor))].sort((a, b) => a.localeCompare(b)),
    [entries],
  );

  return (
    <main className="shell-main audit-page" aria-label={t('Activity')}>
      <header className="page-hero">
        <div>
          <h1 className="page-title">{t('Activity')}</h1>
          <p className="page-hero-sub">
            {t('Who did what, and when. Every run cancelled, workflow published, credential stored and sign-in, newest first. Nothing here can be edited or deleted.')}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => void load()}>
          <Icon name="refresh" size={14} /> {t('Refresh')}
        </button>
      </header>

      <div className="conn-toolbar">
        <div className="conn-tabs" role="tablist" aria-label={t('Filter by kind')}>
          {FAMILIES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={family === item.key}
              className={`conn-tab${family === item.key ? ' active' : ''}`}
              onClick={() => setFamily(item.key)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <select
          className="connector-search audit-actor"
          aria-label={t('Filter by person')}
          value={actor}
          onChange={(event) => setActor(event.target.value)}
        >
          <option value="">{t('Everyone')}</option>
          {actors.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="empty-note">{t('Could not load activity: {error}', { error })}</p>}
      {!entries && !error && <p className="empty-note">{t('Loading activity...')}</p>}
      {shown?.length === 0 && <p className="empty-note">{t('Nothing recorded yet.')}</p>}

      {shown && shown.length > 0 && (
        <div className="runs-table-wrap">
        <table className="runs-table audit-table">
          <thead>
            <tr>
              <th scope="col">{t('When')}</th>
              <th scope="col">{t('Who')}</th>
              <th scope="col">{t('What happened')}</th>
              <th scope="col">{t('To')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry) => (
              <tr key={entry.auditId} className={entry.outcome === 'denied' ? 'audit-denied' : undefined}>
                <td className="audit-when" title={entry.at}>
                  {timeAgo(entry.at, Date.now(), locale)}
                </td>
                <td className="audit-actor-cell">{entry.actor}</td>
                <td>
                  {entry.outcome === 'denied' && <Icon name="alert" size={14} className="audit-warn" />}
                  {describe(entry, t)}
                  <span className="audit-action">{entry.action}</span>
                </td>
                <td className="audit-target">{entityLink(entry)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </main>
  );
}
