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
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ReactFlowProvider } from '@xyflow/react';
import { api, ApiError } from '../api.js';
import { toast } from '../toast-store.js';
import { Icon } from '../ui/Icon.js';
import { useFlow } from '../flow-store.js';
import { ensureUplift } from '../uplift-store.js';
import { statusText, useI18n } from '../i18n.js';
import { BuilderCanvas } from './BuilderCanvas.js';
import { NodeDetails } from './inspector/NodeDetails.js';
import { entryFor } from './inspector/upstream-variables.js';
import { Palette } from './Palette.js';
import { ConsentModal, type ConsentChoice } from './ConsentModal.js';
import { CloudWorkflowModal, DegradedBanner } from './CloudControls.js';
import { Modal } from './inspector/Modal.js';
import { timeAgo } from '../runs/format.js';
import { BuilderLoading, useBuilderResources } from './BuilderResources.js';
import { BuilderFeedback, BuilderToolbar, type BuilderAction } from './BuilderToolbar.js';
import { BuilderRunPanel } from './BuilderRunPanel.js';
import { useCanvasRun } from './use-canvas-run.js';

export function BuilderPage() {
  const { locale, t } = useI18n();
  const { workflowId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const flow = useFlow();
  const { catalogue, error: loadError, retry } = useBuilderResources(workflowId);
  const [savedAt, setSavedAt] = useState<string>();
  const [runError, setRunError] = useState<string>();
  const [action, setAction] = useState<BuilderAction>();
  // Run replay: ?run=<executionId> paints a FINISHED run's path onto the
  // canvas - taken steps coloured by outcome, orphaned branches greyed.
  const [searchParams] = useSearchParams();
  const replayRun = searchParams.get('run') ?? undefined;
  const { manualRun, paint, replayStatus, replayLogs, beginRun, clear: clearRunPaint, clearReplay, refresh: refreshRun } = useCanvasRun(flow.workflowId, replayRun);
  const [openRunId, setOpenRunId] = useState<string>();
  const [detailId, setDetailId] = useState<string>();
  const detailNode = flow.nodes.find((node) => node.id === detailId);
  const openNode = useCallback((nodeId: string) => {
    useFlow.getState().select(nodeId);
    setDetailId(nodeId);
  }, []);
  const closeNode = () => {
    setDetailId(undefined);
    if (detailId) requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`.builder-canvas .react-flow__node[data-id="${CSS.escape(detailId)}"]`)
        ?.focus({ preventScroll: true });
    });
  };

  const [libOpen, setLibOpen] = useState(false);
  // The workflow's cloud toggle lives behind the bar's cloud button; the
  // button itself only exists when the instance has a cloud at all.
  useEffect(ensureUplift, []);
  const [cloudOpen, setCloudOpen] = useState(false);
  // Versions panel: the changeset history from the store (pure read).
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<
    { version: number; changeset: number; status: string; updatedAt?: string; steps: number }[]
  >();
  const openVersions = () => {
    setVersionsOpen(true);
    if (workflowId) {
      api
        .workflowVersions(workflowId)
        .then((result) => setVersions(result.items))
        .catch(() => setVersions([]));
    }
  };
  // When the library was opened from a node's "+", the picked step connects
  // straight off that node's output.
  const [libFrom, setLibFrom] = useState<{ nodeId: string; sourceHandle?: string }>();

  const openLibraryAfter = useCallback((nodeId: string, sourceHandle?: string) => {
    setLibFrom({ nodeId, sourceHandle });
    setLibOpen(true);
  }, []);
  const closeLibrary = useCallback(() => {
    setLibOpen(false);
    setLibFrom(undefined);
  }, []);

  // Save creates a new workflow (server-assigned id) or updates the current
  // one; on create we move to its /edit URL so the id is in the route.
  const save = async () => {
    setRunError(undefined);
    setAction('save');
    try {
      const id = await flow.save();
      setSavedAt(new Date().toISOString());
      toast.success(t('Draft saved'));
      if (id && id !== workflowId) navigate(`/workflows/${encodeURIComponent(id)}/edit`, { replace: true });
      return id;
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : t('Could not save. Try again.');
      setRunError(message);
      toast.error(message);
      return undefined;
    } finally {
      setAction(undefined);
    }
  };

  // The consent gate: pending while the modal is up; the user's answer
  // resumes the run with it.
  const [consentAsk, setConsentAsk] = useState(false);

  // Run executes the current graph once, right now, and stays on the builder -
  // it does not publish, so a single action step (e.g. an email node) runs
  // without needing a trigger. Publishing is the separate Publish button.
  const run = async (consent?: ConsentChoice) => {
    // First cloud route of this workflow: ask before anything leaves this
    // computer. Run time only - the gate never appears while editing.
    if (flow.cloudRouting?.enabled && !flow.cloudRouting.consentAt && !consent) {
      setConsentAsk(true);
      return;
    }
    setRunError(undefined);
    clearRunPaint();
    setAction('run');
    try {
      // "Don't ask again": stamp the consent on the workflow itself, so the
      // saved definition remembers; an unticked yes stays run-only below.
      if (consent?.decision === 'cloud' && consent.remember) {
        flow.setCloudRouting({ ...flow.cloudRouting, enabled: true, consentAt: new Date().toISOString() });
      }
      const { nodes, edges, cloudRouting, save: saveFlow } = useFlow.getState();
      const id = await saveFlow();
      setSavedAt(new Date().toISOString());
      if (!id) return;
      // Put the new id in the URL (still on the builder), never the runs page.
      if (id !== workflowId) navigate(`/workflows/${encodeURIComponent(id)}/edit`, { replace: true });
      const started = await api.startExecution({
        workflowId: id,
        definition: { nodes, edges, cloudRouting },
        input: {},
        ...(consent?.decision === 'cloud' && !consent.remember ? { cloudConsent: true } : {}),
      });
      beginRun(started.executionId);
      setOpenRunId(started.executionId);
      toast.info(t('Run started'));
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : t('Could not run the workflow');
      setRunError(message);
      toast.error(message);
    } finally {
      setAction(undefined);
    }
  };

  // A graph with an API Start is a synchronous endpoint: it is published (not
  // "run"), then called over HTTP. Publish and show its callable URL.
  const apiStart = flow.nodes.find((node) => node.type === 'apiconfig');
  const apiPath = String((apiStart?.data?.config as { path?: unknown } | undefined)?.path ?? '').trim();

  const publish = async () => {
    setRunError(undefined);
    setAction('publish');
    try {
      const id = await flow.save();
      setSavedAt(new Date().toISOString());
      if (!id) return;
      if (id !== workflowId) navigate(`/workflows/${encodeURIComponent(id)}/edit`, { replace: true });
      await api.publishWorkflow(id);
      flow.setStatus('published');
      let message = t('{name} is live - Metis will run it on its trigger', { name: flow.name });
      if (apiStart) {
        message = apiPath ? t('API published - call POST /api/apiworkflow/{path}', { path: apiPath }) : t('API published');
      }
      toast.success(message);
    } catch (cause) {
      const raw = cause instanceof ApiError ? cause.message : t('Could not publish the workflow');
      // Publishing makes a workflow run on its own trigger, so it needs one.
      // Point the user at a trigger (or Run, to just execute it once).
      const message = /trigger/i.test(raw)
        ? t('To publish, start the workflow with a trigger (a Schedule or Webhook). To run it once now, use Run.')
        : raw;
      setRunError(message);
      toast.error(message);
    } finally {
      setAction(undefined);
    }
  };

  const watching = Boolean(manualRun?.watching);
  const empty = flow.nodes.length === 0;
  if (!catalogue) return <BuilderLoading error={loadError} retry={retry} />;

  const runOrigin = { from: location.pathname + location.search };
  const addStep = <button
    type="button"
    className={`btn btn-primary${empty && !replayRun ? '' : ' b-add'}`}
    onClick={() => { setLibFrom(undefined); setLibOpen(true); }}
  ><Icon name="plus" size={16} /> {t('Add step')}</button>;

  return (
    <section className="builder" aria-label={t('Workflow builder')} inert={detailNode ? true : undefined} aria-hidden={detailNode ? true : undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey) || !event.currentTarget.contains(event.target as Node)) return;
        if (action || watching || empty || apiStart || detailNode || libOpen || event.defaultPrevented) return;
        event.preventDefault();
        void run();
      }}>
      <BuilderToolbar
        action={action} watching={watching} hasApiStart={Boolean(apiStart)} onVersions={openVersions}
        onCloud={() => setCloudOpen(true)} onSave={() => void save()} onRun={() => void run()} onPublish={() => void publish()}
      />
      <BuilderFeedback dirty={flow.dirty} saved={Boolean(savedAt)} error={runError} />
      {/* One React Flow provider around the whole body so the library (outside
          the canvas) can place new nodes in the current viewport. */}
      <ReactFlowProvider>
        <div className="builder-body">
          {/* Wait for the catalogue before mounting the canvas: otherwise the
              first render has placeholder node categories, and the recompute
              when the catalogue lands re-creates every node object
              mid-measurement, which races the edge rendering to nothing. */}
          {replayRun && (
            <div className="replay-banner" role="status">
              <span className={`status status-${replayStatus ?? 'running'}`}>{replayStatus ? statusText(replayStatus, t) : '…'}</span>
              <span>
                {t('Viewing run {id} on the canvas', { id: replayRun })}
              </span>
              <Link className="btn btn-sm" to={`/executions/${encodeURIComponent(replayRun)}`} state={runOrigin}>
                {t('Run detail')}
              </Link>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  clearReplay();
                  navigate(location.pathname, { replace: true });
                }}
              >
                {t('Exit run view')}
              </button>
            </div>
          )}
          {paint.degradedRun && !watching && (
            <DegradedBanner
              belowReplay={Boolean(replayRun)}
              why={Object.values(paint.degraded)[0]?.why}
              onSeeStep={() => { const nodeId = Object.keys(paint.degraded)[0]; if (nodeId) openNode(nodeId); }}
            />
          )}
          <BuilderCanvas
            catalogue={catalogue}
            onAddAfter={openLibraryAfter}
            onOpenNode={openNode}
            runStates={paint.states}
            runBadges={paint.badges}
            runDegraded={paint.degraded}
          />
          {empty && !replayRun ? <div className="b-start b-empty">
            <div className="b-start-content">
              <h1>{t('Start with one step')}</h1>
              <p>{t('Run tries your draft once. Publish makes it available through a trigger or an API endpoint.')}</p>
              {addStep}
            </div>
          </div> : addStep}
          {versionsOpen && (
            <Modal title={t('Versions')} onClose={() => setVersionsOpen(false)}>
              <div className="versions-list">
                {versions === undefined && <p className="help">{t('Loading…')}</p>}
                {versions?.length === 0 && <p className="help">{t('No saved versions yet.')}</p>}
                {versions?.map((entry) => (
                  <div className="versions-row" key={`${entry.version}-${entry.changeset}`}>
                    <span className="mono">
                      v{entry.version}·c{entry.changeset}
                    </span>
                    <span className={`status status-${entry.status}`}>{statusText(entry.status, t)}</span>
                    <span className="versions-when">
                      {entry.updatedAt ? timeAgo(entry.updatedAt, Date.now(), locale) : ''}
                    </span>
                    <span className="versions-steps">{t('{count} steps', { count: entry.steps })}</span>
                  </div>
                ))}
              </div>
              <p className="help">
                {t('Every save is a new changeset; publish marks the live one. Runs show which version they executed.')}
              </p>
            </Modal>
          )}
          {cloudOpen && <CloudWorkflowModal onClose={() => setCloudOpen(false)} />}
          {manualRun && !replayRun && <BuilderRunPanel key={manualRun.executionId} run={manualRun} nodes={flow.nodes}
            catalogue={catalogue} origin={runOrigin} expanded={openRunId === manualRun.executionId}
            onToggle={() => setOpenRunId(openRunId === manualRun.executionId ? undefined : manualRun.executionId)}
            onEditStep={openNode} onRefresh={refreshRun} />}
          {consentAsk && (
            <ConsentModal onChoose={(choice) => { setConsentAsk(false); run(choice).catch(() => undefined); }} />
          )}
          <Palette
            catalogue={catalogue}
            open={libOpen}
            onClose={closeLibrary}
            fromNodeId={libFrom?.nodeId}
            fromHandle={libFrom?.sourceHandle}
          />
          {detailNode && <NodeDetails key={detailNode.id} node={detailNode} entry={entryFor(catalogue, detailNode)}
            catalogue={catalogue} onSave={save} busy={Boolean(action)} onClose={closeNode}
            logs={(replayRun ? replayLogs : manualRun?.logs) ?? []} replay={Boolean(replayRun)} />}
        </div>
      </ReactFlowProvider>
    </section>
  );
}
