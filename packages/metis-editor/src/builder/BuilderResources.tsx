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
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError, type CatalogueEntry } from '../api.js';
import { useFlow } from '../flow-store.js';
import { useI18n } from '../i18n.js';
import { Icon } from '../ui/Icon.js';

type Failure = 'missing' | 'workflow' | 'catalogue';
const failures = {
  missing: 'This workflow is no longer available.',
  workflow: 'Could not open this workflow.',
  catalogue: 'Could not load the step library.',
} as const;

export function useBuilderResources(workflowId: string | undefined) {
  const loadedId = useFlow((state) => state.workflowId);
  const [newReady, setNewReady] = useState(false);
  const [catalogue, setCatalogue] = useState<CatalogueEntry[]>();
  const [catalogueFailed, setCatalogueFailed] = useState(false);
  const [workflowFailure, setWorkflowFailure] = useState<{ id: string; cause: 'missing' | 'workflow' }>();
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!workflowId) {
      useFlow.getState().reset();
      setNewReady(true);
    } else {
      setNewReady(false);
    }
  }, [workflowId]);

  useEffect(() => {
    const controller = new AbortController();
    setWorkflowFailure(undefined);
    const current = useFlow.getState();
    // Preserve selection through the /new → /edit transition after a save.
    if (workflowId && current.workflowId !== workflowId) {
      current.load(workflowId, controller.signal).catch((error: unknown) => {
        const cause = error instanceof ApiError && error.status === 404 ? 'missing' : 'workflow';
        if (!controller.signal.aborted) setWorkflowFailure({ id: workflowId, cause });
      });
    }
    return () => controller.abort();
  }, [workflowId, loadAttempt]);

  useEffect(() => {
    let active = true;
    setCatalogueFailed(false);
    api.catalogue().then((result) => {
      if (active) setCatalogue(result.entries);
    }).catch(() => {
      if (active) setCatalogueFailed(true);
    });
    return () => { active = false; };
  }, [loadAttempt]);

  const definitionReady = workflowId ? loadedId === workflowId : newReady;
  let error: Failure | undefined;
  if (catalogueFailed && !catalogue) error = 'catalogue';
  if (workflowFailure?.id === workflowId) error = workflowFailure?.cause ?? error;

  return { catalogue: definitionReady ? catalogue : undefined, error, retry: () => setLoadAttempt((attempt) => attempt + 1) };
}

export function BackToWorkflows() {
  const { t } = useI18n();
  return <Link className="btn btn-icon b-back" to="/workflows" aria-label={t('Back to workflows')}>
    <Icon name="arrow-left" size={16} />
  </Link>;
}

export function BuilderLoading({ error, retry }: { error?: Failure; retry(): void }) {
  const { t } = useI18n();
  return <section className="builder" aria-label={t('Workflow builder')}>
    <div className="builder-bar b-head"><BackToWorkflows /><strong>{t('Workflow builder')}</strong></div>
    <div className="builder-body b-start">
      {error ? <div className="b-start-content">
        <p role="alert">{t(failures[error])}</p>
        {error === 'missing' ? <Link className="btn" to="/workflows">{t('Workflows')}</Link>
          : <button type="button" className="btn" onClick={retry}>{t('Retry')}</button>}
      </div> : <p role="status">{t('Loading…')}</p>}
    </div>
  </section>;
}