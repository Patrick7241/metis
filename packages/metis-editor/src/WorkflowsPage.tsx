/*
 * Copyright 2026 Seillen Ltd
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, type CatalogueEntry, type WorkflowItem } from './api.js';
import { categoryOf, nodeIcon } from './builder/node-visual.js';
import { statusText, useI18n } from './i18n.js';
import { RunExplorerPanel } from './runs/RunExplorerPanel.js';
import { getOperateSummary } from './runs/temporal-api.js';
import { useRunExplorer } from './runs/use-run-explorer.js';
import { toast } from './toast-store.js';
import { ConfirmDialog } from './ui/ConfirmDialog.js';
import { ConsoleHeader } from './ui/ConsoleHeader.js';
import { Icon } from './ui/Icon.js';
import { chainPreview } from './workflow-chain.js';

function WorkflowChain({ workflow, catalogue }: { workflow: WorkflowItem; catalogue: CatalogueEntry[] }) {
  const { shown, overflow } = chainPreview(workflow.nodes ?? [], workflow.edges ?? [], 3);
  if (shown.length === 0) return null;
  return (
    <span className="wf-chain" aria-hidden="true">
      {shown.map((node, index) => {
        const category = categoryOf(node.type, catalogue);
        return (
          <span className="chain-step" key={node.id}>
            {index > 0 && <Icon name="chevron" size={12} className="chain-arrow" />}
            <span className={`chain-chip cat-${category}`}><Icon name={nodeIcon(node.type, category)} size={14} /></span>
          </span>
        );
      })}
      {overflow > 0 && <span className="chain-more">+{overflow}</span>}
    </span>
  );
}

function WorkflowCard({ workflow, catalogue, onDelete }: {
  workflow: WorkflowItem;
  catalogue: CatalogueEntry[];
  onDelete(): void;
}) {
  const { t } = useI18n();
  const steps = (workflow.nodes ?? []).length;
  const href = `/workflows/${encodeURIComponent(workflow.id)}`;
  return (
    <li className="wf-card">
      <Link className="wf-main" to={`${href}/edit`}>
        <span className="workflow-mark" aria-hidden="true"><Icon name={workflow.type === 'api' ? 'globe' : 'workflow'} size={17} /></span>
        <span className="wf-info">
          <span className="wf-name">
            <strong title={workflow.name}>{workflow.name}</strong>
            <span className={`status status-${workflow.status}`}>{statusText(workflow.status, t)}</span>
          </span>
          <span className="wf-meta">
            {t(steps === 1 ? '{count} step' : '{count} steps', { count: steps })}
            {workflow.type === 'api' && ` · ${t('HTTP endpoint')}`}
            {workflow.version !== undefined && <> · <span className="mono">v{workflow.version}.{workflow.changeset ?? 0}</span></>}
          </span>
          {workflow.description && <span className="wf-description" title={workflow.description}>{workflow.description}</span>}
        </span>
        <WorkflowChain workflow={workflow} catalogue={catalogue} />
        <Icon name="chevron" size={16} className="wf-go" />
      </Link>
      <span className="wf-side">
        <Link className="btn btn-ghost btn-sm" to={`${href}/runs`}>
          <Icon name="clock" size={14} /> {t('Runs')}
        </Link>
        <button type="button" className="btn btn-ghost btn-icon wf-delete" title={t('Delete')} aria-label={t('Delete')} onClick={onDelete}>
          <Icon name="trash" size={16} />
        </button>
      </span>
    </li>
  );
}

const FILTERS = { all: 'All', published: 'Published', draft: 'Draft' } as const;

export function WorkflowsPage() {
  const { t } = useI18n();
  const explorer = useRunExplorer(10);
  const [namespace, setNamespace] = useState<string>();
  const [namespaceRevision, setNamespaceRevision] = useState(0);
  useEffect(() => {
    let active = true;
    getOperateSummary().then(({ namespace }) => { if (active) setNamespace(namespace); }).catch(() => undefined);
    return () => { active = false; };
  }, [namespaceRevision]);

  return (
    <main className="shell-main home-page console-page" aria-label={t('Workflows')}>
      <ConsoleHeader area={t('Build')} icon="workflow" title={t('Workflows')}
        description={t('View runs in the connected Temporal namespace, or build and publish workflows in Metis.')}
      >
        <Link className="btn btn-primary home-new-btn" to="/workflows/new"><Icon name="plus" size={16} /> {t('New workflow')}</Link>
      </ConsoleHeader>
      <RunExplorerPanel explorer={explorer} namespace={namespace} workflows refreshResources={() => setNamespaceRevision((version) => version + 1)} />
      <WorkflowLibrary />
    </main>
  );
}

function WorkflowLibrary() {
  const { locale, t } = useI18n();
  const [items, setItems] = useState<WorkflowItem[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [catalogue, setCatalogue] = useState<CatalogueEntry[]>([]);
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all');
  const [query, setQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<WorkflowItem>();
  const request = useRef(0);

  const load = useCallback(async (next?: string) => {
    const attempt = ++request.current;
    setLoading(true);
    setError(false);
    try {
      const page = await api.listWorkflows(next);
      if (attempt !== request.current) return;
      setItems((current) => {
        const combined = new Map(next ? current.map((item) => [item.id, item]) : []);
        for (const item of page.items) combined.set(item.id, item);
        return [...combined.values()];
      });
      setCursor(page.cursor === next ? undefined : page.cursor);
    } catch {
      if (attempt === request.current) setError(true);
    } finally {
      if (attempt === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void load();
    api.catalogue().then((value) => { if (active) setCatalogue(value.entries); }).catch(() => undefined);
    return () => { active = false; request.current++; };
  }, [load]);

  const remove = async (workflow: WorkflowItem) => {
    setPendingDelete(undefined);
    try {
      await api.deleteWorkflow(workflow.id);
      setItems((current) => current.filter((item) => item.id !== workflow.id));
      toast.success(t('Workflow deleted'));
    } catch {
      toast.error(t('Could not delete workflow'));
    }
  };

  const needle = query.trim().normalize('NFKC').toLocaleLowerCase(locale);
  const visible = items.filter((item) => (filter === 'all' || item.status === filter)
    && [item.name, item.id, item.description ?? ''].some((field) => field.normalize('NFKC').toLocaleLowerCase(locale).includes(needle)));

  return (
    <>
      <section className="workflows-library console-panel" aria-labelledby="workflow-library-title" aria-busy={loading}>
        <header className="console-panel-head">
          <div><h2 id="workflow-library-title">{t('Saved definitions')}</h2><p>{t('Open a definition to edit steps, or view its runs.')}</p></div>
        </header>
        {(items.length > 0 || cursor) && <div className="workflow-tools">
          <label className="console-search">
            <Icon name="search" size={16} />
            <input type="search" aria-label={t('Search saved workflows')} placeholder={t('Search name, ID or description')} value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <div className="console-switch" role="group" aria-label={t('Filter by status')}>
            {Object.entries(FILTERS).map(([key, label]) => (
              <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key as keyof typeof FILTERS)}>{t(label)}</button>
            ))}
          </div>
        </div>}
        {error && <div className="console-notice run-error" role="alert">{t('Could not load saved workflows.')}
          <button type="button" className="btn btn-sm" onClick={() => void load(cursor)}>{t('Retry')}</button>
        </div>}
        {loading && items.length === 0 && <div className="library-loading" role="status">{t('Loading…')}</div>}
        {!loading && !error && items.length === 0 && !cursor && <div className="console-empty">
          <span className="console-icon"><Icon name="workflow" size={24} /></span>
          <h3>{t('No saved Metis definitions')}</h3><p>{t('Start from a blank canvas: add steps, connect them, press Run.')}</p>
          <Link className="btn btn-primary" to="/workflows/new">{t('Create your first workflow')}</Link>
        </div>}
        {visible.length > 0 && <ul className="wf-list">
          {visible.map((workflow) => <WorkflowCard key={workflow.id} workflow={workflow} catalogue={catalogue} onDelete={() => setPendingDelete(workflow)} />)}
        </ul>}
        {!loading && !error && visible.length === 0 && (items.length > 0 || cursor) && <div className="console-empty">
          <h3>{t('No saved workflows match these filters.')}</h3>
          {(query || filter !== 'all') && <button type="button" className="btn btn-sm" onClick={() => { setFilter('all'); setQuery(''); }}>{t('Clear filters')}</button>}
        </div>}
        {(items.length > 0 || cursor) && <footer className="console-panel-foot">
          <p>{t('{shown} of {loaded} loaded definitions', { shown: visible.length, loaded: items.length })}{cursor && <> · {t('Filters apply to loaded definitions.')}</>}</p>
          {cursor && <button type="button" className="btn btn-sm" disabled={loading} onClick={() => void load(cursor)}>{t(loading ? 'Loading…' : 'Load more')}</button>}
        </footer>}
      </section>
      {pendingDelete && <ConfirmDialog
        title={t('Delete "{name}"?', { name: pendingDelete.name })}
        body={t('The workflow and its draft are removed from your list. Past runs stay visible in Operate.')}
        confirmLabel={t('Delete')}
        onConfirm={() => void remove(pendingDelete)}
        onCancel={() => setPendingDelete(undefined)}
      />}
    </>
  );
}