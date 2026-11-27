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
import type { NativeRunStep } from './temporal-api.js';
import { statusText, useI18n, type Locale, type Message, type Translate } from '../i18n.js';

const kindLabels: Record<NonNullable<NativeRunStep['kind']>, Message> = {
  workflow: 'Workflow event', activity: 'Activity task', timer: 'Timer', child: 'Child workflow',
  signal: 'Signal', update: 'Update', business: 'Business wait',
};

type EventPhase = NonNullable<NativeRunStep['events']>[number]['phase'];
const phaseLabels: Record<EventPhase, Message> = {
  recorded: 'Received', scheduled: 'Scheduled', started: 'Started', accepted: 'Update accepted', completed: 'Event completed',
  failed: 'Event failed', cancelled: 'Event canceled', terminated: 'Event terminated', timed_out: 'Timed out', continued_as_new: 'Continued as new',
};

const createTimeFormat = (locale: Locale) => new Intl.DateTimeFormat(locale, {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  fractionalSecondDigits: 3,
});
const timeFormats = { en: createTimeFormat('en'), 'zh-CN': createTimeFormat('zh-CN') };

const workflowLabels: Partial<Record<EventPhase, Message>> = {
  started: 'Started', completed: 'Workflow completed', failed: 'Workflow failed', cancelled: 'Workflow cancelled',
  terminated: 'Workflow terminated', timed_out: 'Workflow timed out', continued_as_new: 'Continued as new',
};

function demoActivity(step: NativeRunStep, workflowType?: string): Message | undefined {
  if (step.kind !== 'activity') return undefined;
  if (workflowType === 'ModelLifecycle' && step.label === 'check_model') return 'check_model';
  if (workflowType === 'GreetingApproval' && step.label === 'greet_in_chinese') return 'greet_in_chinese';
  return undefined;
}

/** Translate generated labels and well-known demo activities, not arbitrary SDK names or payloads. */
export function stepLabel(step: NativeRunStep, t: Translate, workflowType?: string): string {
  const demo = demoActivity(step, workflowType);
  if (demo) return t(demo);
  if (step.id === 'greeting-reply') return t(step.kind === 'business' ? 'Waiting for an approval reply' : 'Approval reply received');
  if (step.id === 'business-approval') return t('Waiting for approval');
  if (step.id === 'business-offline') return t('Waiting for retirement confirmation');
  const phase = step.events?.[0]?.phase;
  const workflowLabel = step.kind === 'workflow' && phase ? workflowLabels[phase] : undefined;
  if (workflowLabel) return t(workflowLabel);
  if (step.kind === 'timer') return t('Timer');
  if (step.kind === 'signal' && step.label.startsWith('Signal: ')) return t('Signal: {name}', { name: step.label.slice(8) });
  if (step.kind === 'update' && step.label.startsWith('Update: ')) return t('Update: {name}', { name: step.label.slice(8) });
  return step.label;
}

export function NativeStepStatus({ state }: { state: NativeRunStep['state'] }) {
  const { t } = useI18n();
  return <span className={`status status-${state}`}>{statusText(state, t)}</span>;
}

export function NativeStepDetails({ step, steps, workflowType, onSelect }: {
  step: NativeRunStep;
  steps: NativeRunStep[];
  workflowType?: string;
  onSelect: (id: string) => void;
}) {
  const { locale, t } = useI18n();
  const label = stepLabel(step, t, workflowType);
  return (
    <section id="native-step-details" className="ov-card native-step-details" aria-labelledby="native-step-title">
      <h2 id="native-step-title">{t('Step details')}</h2>
      <label className="field">
        {t('Select step')}
        <select value={step.id} onChange={(event) => onSelect(event.target.value)}>
          {steps.map((item, index) => (
            <option key={item.id} value={item.id}>{index + 1}. {stepLabel(item, t, workflowType)} · {statusText(item.state, t)}</option>
          ))}
        </select>
      </label>
      <h3>{label}</h3>
      <dl className="native-step-facts">
        {step.kind === 'activity' && label !== step.label && <><dt>{t('Activity name')}</dt><dd className="mono">{step.label}</dd></>}
        <dt>{t('Status')}</dt><dd><NativeStepStatus state={step.state} /></dd>
        {step.kind && <><dt>{t('Type')}</dt><dd>{t(kindLabels[step.kind])}</dd></>}
        {step.attempt !== undefined && <><dt>{t('Attempts')}</dt><dd>{step.attempt}</dd></>}
      </dl>
      {step.state === 'scheduled' && <p className="help">{t('Scheduling was recorded, but no start or completion has been recorded yet.')}</p>}
      {step.state === 'unknown' && <p className="help">{t('The run ended, but the history does not record this step’s outcome.')}</p>}
      {step.events?.length ? (
        <>
          <h4>{t('Temporal events')}</h4>
          <ol className="native-step-events">
            {step.events.map((event) => (
              <li key={event.id}>
                <strong>{t(phaseLabels[event.phase])}</strong> <span className="mono">#{event.id}</span>
                {event.at
                  ? <time dateTime={event.at} title={event.at}>{timeFormats[locale].format(new Date(event.at))}</time>
                  : <span>{t('Time not recorded')}</span>}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="help">{t(step.kind === 'business'
          ? 'Waiting state comes from a workflow query and has no Temporal history timestamp.'
          : 'No Temporal event details are available.')}</p>
      )}
    </section>
  );
}