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
import { Link } from 'react-router';
import { useFlow } from '../flow-store.js';
import { statusText, useI18n } from '../i18n.js';
import { useTheme } from '../theme.js';
import { useUplift } from '../uplift-store.js';
import { Icon } from '../ui/Icon.js';
import { LanguageSwitch } from '../ui/LanguageSwitch.js';
import { BackToWorkflows } from './BuilderResources.js';
import { needsRunStatus, type ManualRun } from './use-canvas-run.js';

export type BuilderAction = 'save' | 'run' | 'publish';

export function BuilderToolbar({ action, watching, hasApiStart, onVersions, onCloud, onSave, onRun, onPublish }: {
  action?: BuilderAction;
  watching: boolean;
  hasApiStart: boolean;
  onVersions(): void;
  onCloud(): void;
  onSave(): void;
  onRun(): void;
  onPublish(): void;
}) {
  const { t } = useI18n();
  const flow = useFlow();
  const { theme, toggle } = useTheme();
  const uplift = useUplift();
  const published = flow.status === 'published';
  const runDisabled = Boolean(action) || watching || flow.nodes.length === 0;
  const idlePublishLabel = hasApiStart ? 'Publish API' : 'Publish';
  return <div className="builder-bar b-head">
    <div className="b-identity">
      <BackToWorkflows />
      <input className="builder-name-input b-name" value={flow.name} aria-label={t('Workflow name')}
        onChange={(event) => flow.setName(event.target.value)} />
      <span className={`status b-status status-${published ? 'published' : 'draft'}`}>{t(published ? 'Published' : 'Draft')}</span>
    </div>
    <div className="b-preferences">
      <LanguageSwitch />
      <button type="button" className="btn btn-icon b-theme" aria-label={t('Switch color theme')} onClick={toggle}>
        <Icon name={theme === 'light' ? 'moon' : 'sun'} size={16} />
      </button>
      {uplift.cloud !== 'disabled' && <button type="button" className={`btn btn-icon b-cloud${flow.cloudRouting?.enabled ? ' on' : ''}`}
        aria-label={t('Cloud for this workflow')} title={t('Cloud for this workflow')} onClick={onCloud}>
        <Icon name="cloud" size={16} />
      </button>}
    </div>
    <div className="b-actions">
      <button type="button" className="btn" disabled={!flow.exists} onClick={onVersions}>
        <Icon name="clock" size={14} /> {t('Versions')}
      </button>
      <button type="button" className="btn" disabled={Boolean(action)} onClick={onSave}>
        <Icon name="save" size={14} /> {t(action === 'save' ? 'Saving' : 'Save draft')}
      </button>
      {!hasApiStart && <button type="button" className="btn btn-soft" disabled={runDisabled} onClick={onRun}>
        <Icon name="play" size={14} /> {t(action === 'run' || watching ? 'Running...' : 'Run')}
      </button>}
      <button type="button" className="btn btn-primary" disabled={runDisabled} onClick={onPublish}>
        <Icon name={hasApiStart ? 'plug' : 'send'} size={14} /> {t(action === 'publish' ? 'Publishing...' : idlePublishLabel)}
      </button>
    </div>
  </div>;
}

export function BuilderFeedback({ dirty, saved, error, run, origin, onClear }: {
  dirty: boolean;
  saved: boolean;
  error?: string;
  run?: ManualRun;
  origin: { from: string };
  onClear(): void;
}) {
  const { t } = useI18n();
  if (!dirty && !saved && !error && !run) return null;
  return <div className="b-feedback">
    {dirty && <span className="dirty-hint">{t('Unsaved changes')}</span>}
    {saved && !dirty && <span className="saved-hint">{t('Saved')}</span>}
    {error && <p role="alert" className="run-error">{error}</p>}
    {run && <RunFeedback run={run} origin={origin} onClear={onClear} />}
  </div>;
}

function RunFeedback({ run, origin, onClear }: { run: ManualRun; origin: { from: string }; onClear(): void }) {
  const { t } = useI18n();
  let label = t('Run started');
  if (run.status) label = t('Manual run: {status}', { status: statusText(run.status, t) });
  if (!run.watching && needsRunStatus(run.status)) label = t('Status checks paused. Open the run for its latest status.');
  return <div className="b-run-watch">
    <span role="status">{label}</span>
    <Link className="btn btn-sm" to={`/executions/${encodeURIComponent(run.executionId)}`} state={origin}>{t('Run detail')}</Link>
    {!run.watching && <button type="button" className="btn btn-icon btn-sm" aria-label={t('Dismiss run status')} onClick={onClear}>
      <Icon name="x" size={14} />
    </button>}
  </div>;
}