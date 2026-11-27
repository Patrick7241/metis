/*
 * Copyright 2026 Seillen Ltd
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { statusText, useI18n, type Message } from '../i18n.js';
import { Icon } from '../ui/Icon.js';
import type { NativeRunTrace } from './temporal-api.js';
import { temporalWebUiHref } from './temporal-ui.js';

const activityStates = { scheduled: 'Scheduled', started: 'Started', cancel_requested: 'Cancel requested', unknown: 'Outcome not recorded' } as const;

export function NativeRunFacts({ trace }: { trace: NativeRunTrace }) {
  const { locale, t } = useI18n();
  const info = trace.info;
  const parent = info?.parent;
  const parentHref = trace.namespace && parent && temporalWebUiHref({ namespace: trace.namespace, ...parent });
  const times = [['Started', info?.startTime], ['Ended', info?.closeTime]] as const;
  const identities: [Message, string | undefined][] = [
    ['Connected namespace', trace.namespace], ['Task queue', info?.taskQueue], ['Run ID', trace.runId],
  ];
  return (
    <section className="console-panel native-run-facts" aria-label={t('Run details')}>
      <dl>
        <div><dt>{t('Status')}</dt><dd><span className={`status status-${trace.status.toLowerCase()}`}>{statusText(trace.status, t)}</span></dd></div>
        {identities.map(([label, value]) => value && <div key={label}><dt>{t(label)}</dt><dd className="mono" title={value}>{value}</dd></div>)}
        {times.map(([label, value]) => value && <div key={label}><dt>{t(label)}</dt><dd><time dateTime={value}>{new Date(value).toLocaleString(locale)}</time></dd></div>)}
        {info?.historyLength !== undefined && <div><dt>{t('History events')}</dt><dd>{info.historyLength.toLocaleString(locale)}</dd></div>}
        {parent && <div><dt>{t('Parent run')}</dt><dd className="mono">
          {parentHref ? <a href={parentHref} title={parent.runId} target="_blank" rel="noreferrer">{parent.workflowId} <Icon name="external" size={12} /></a> : `${parent.workflowId} · ${parent.runId}`}
        </dd></div>}
      </dl>
      {!!info?.pendingActivityCount && <details className="native-pending-activities">
        <summary>{t('Pending activities')} <strong>{info.pendingActivityCount.toLocaleString(locale)}</strong></summary>
        <ul>{info.pendingActivities.map((activity) => <li key={activity.id}>
          <span className="mono" title={activity.id}>{activity.type || activity.id}</span>
          <span>{t(activityStates[activity.state])}</span>
          {activity.attempt !== undefined && <span>{activity.maximumAttempts ? t('attempt {count} of {max}', {
            count: activity.attempt, max: activity.maximumAttempts,
          }) : t('attempt {count}', { count: activity.attempt })}</span>}
        </li>)}</ul>
        {info.pendingActivities.length < info.pendingActivityCount && <p className="help">{t('Showing the first {count} pending activities.', { count: info.pendingActivities.length })}</p>}
      </details>}
    </section>
  );
}