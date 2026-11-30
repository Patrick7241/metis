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
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { CatalogueEntry, WorkflowNode } from '../../api.js';
import { useFlow } from '../../flow-store.js';
import { useI18n } from '../../i18n.js';
import { toast } from '../../toast-store.js';
import { ConfirmDialog } from '../../ui/ConfirmDialog.js';
import { Icon } from '../../ui/Icon.js';
import { catalogueCopy, stepDisplayName } from '../node-copy.js';
import { GuidePanel } from './GuidePanel.js';
import { HistoryTab } from './HistoryTab.js';
import { PolicyTab } from './PolicyTab.js';

const TABS = [
  { id: 'setup', label: 'Parameters' },
  { id: 'policy', label: 'Policy' },
  { id: 'history', label: 'History' },
  { id: 'guide', label: 'Guide' },
] as const;

export function NodeSettings({ node, entry, children, onClose }: {
  node: WorkflowNode;
  entry?: CatalogueEntry;
  children: ReactNode;
  onClose(): void;
}) {
  const { t, locale } = useI18n();
  const flow = useFlow();
  const copy = catalogueCopy(node.type, entry, locale);
  const label = stepDisplayName(node.type, node.data.label, entry, locale);
  const tabs = copy.guide ? TABS : TABS.filter(({ id }) => id !== 'guide');
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('setup');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const tablist = useRef<HTMLDivElement>(null);

  const onTabKey = (event: KeyboardEvent) => {
    const index = tabs.findIndex(({ id }) => id === tab);
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    setTab(tabs[next]!.id);
    tablist.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return <div className="node-settings">
    <div className="ins-tabs" ref={tablist} role="tablist" aria-label={t('Step sections')} onKeyDown={onTabKey}>
      {tabs.map(({ id, label: name }) => <button type="button" role="tab" key={id} id={`tab-${id}`}
        aria-controls={`panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
        className={`ins-tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>{t(name)}</button>)}
    </div>
    <div className="node-settings-page" role="tabpanel" id="panel-setup" aria-labelledby="tab-setup" hidden={tab !== 'setup'}>
      <div className="field" data-no-reference>
        <label htmlFor="node-settings-name">{t('Step name')}</label>
        <input id="node-settings-name" value={label} onChange={(event) => flow.updateLabel(node.id, event.target.value)} />
      </div>
      {children}
      <button type="button" className="btn btn-ghost ins-remove" onClick={() => setConfirmRemove(true)}>
        <Icon name="trash" size={14} /> {t('Remove step')}
      </button>
    </div>
    {tabs.filter(({ id }) => id !== 'setup').map(({ id }) => <div key={id} className="node-settings-page" role="tabpanel"
      id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={tab !== id} data-no-reference>
      {tab === id && id === 'policy' && <PolicyTab node={node} entry={entry} />}
      {tab === id && id === 'history' && <HistoryTab node={node} />}
      {tab === id && id === 'guide' && copy.guide && <GuidePanel markdown={copy.guide} />}
    </div>)}
    {confirmRemove && <ConfirmDialog title={t('Remove "{name}"?', { name: label })}
      body={t('The step and its connections are removed from the canvas. This is saved on your next Save.')}
      onConfirm={() => { flow.removeNode(node.id); onClose(); toast.info(t('Step removed')); }}
      onCancel={() => setConfirmRemove(false)} />}
  </div>;
}