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

/** Node details: map upstream data, edit parameters and read run output together. */
import { useCallback, useEffect, useState } from 'react';
import { Modal } from './Modal.js';
import { CodeEditor } from './CodeEditor.js';
import { editorLanguageFor } from './editor-language.js';
import { failingLineOf } from './failing-line.js';
import { useTestRun } from './use-test-run.js';
import { VariablePalette } from './VariablePalette.js';
import { SetupPanel } from './SetupPanel.js';
import { NodeSettings } from './NodeSettings.js';
import { withObservedVariables } from './upstream-variables.js';
import { formatData, RunDataView, StepResult } from '../RunDataView.js';
import { useFlow } from '../../flow-store.js';
import { type CatalogueEntry, type RunLog, type WorkflowNode } from '../../api.js';
import { validateCode, type SyntaxVerdict } from '../../code-api.js';
import { statusText, useI18n } from '../../i18n.js';
import { stepDisplayName } from '../node-copy.js';

/** Which config key holds the source, honouring the deprecated alias. */
function sourceField(node: WorkflowNode): 'code' | 'script' {
  return node.data?.config?.script !== undefined && node.data?.config?.code === undefined
    ? 'script'
    : 'code';
}

/**
 * One statement of where the problem is, not two. The engine's own message
 * already ends in "[line 3, column 39]" - it has to, because the run path has
 * no separate line field to read - so prefixing "Line 3:" as well says it
 * twice. Take the position off the message and lead with it.
 */
function verdictText(check: SyntaxVerdict): string {
  const message = (check.message ?? 'will not parse').replace(/\[line \d+, column \d+\]$/, '').trim();
  if (check.line === undefined) return message;
  const at = check.column === undefined ? `Line ${check.line}` : `Line ${check.line}, column ${check.column}`;
  return `${at}: ${message}`;
}

const UPSTREAM_REF = /\{\{[^{}\s]+\.data(?:[.\[][^{}]*|)\}\}/;

function lastOutput(logs: RunLog[], nodeId: string) {
  return [...logs].reverse().find((log) => log.nodeId === nodeId && (log.output !== undefined || log.error));
}

/** Offer reuse only for an exact, simple mapping. Other expressions run in the engine. */
function sampleFromRun(mapping: unknown, logs: RunLog[]): unknown {
  if (typeof mapping !== 'string') return undefined;
  const match = /^\{\{([\w-]+)\.data((?:\.[\w-]+)*)\}\}$/.exec(mapping);
  if (!match?.[1]) return undefined;
  const output = lastOutput(logs, match[1])?.output;
  return (match[2]?.split('.').slice(1) ?? []).reduce<unknown>((value, key) =>
    value && typeof value === 'object' && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined, output);
}

function TestSampleInput({ input, hasRunSample, edited, mappedCode, needsUpstream, onChange }: {
  input: string;
  hasRunSample: boolean;
  edited: boolean;
  mappedCode: boolean;
  needsUpstream: boolean;
  onChange(value?: string): void;
}) {
  const { t } = useI18n();
  return <div className="node-test-input" data-no-reference>
    <label className="field-label" htmlFor="workbench-input">{t('Sample input')}</label>
    <p className="help">{t('Only this step runs. Upstream steps are not run again.')}</p>
    {needsUpstream ? <p className="help">{t('Run the workflow to resolve this step’s upstream references.')}</p> : <>
      {hasRunSample && !edited && <p className="help">{t('Using input from the displayed run.')}</p>}
      {mappedCode && !hasRunSample && <p className="help">{t('Use a sample input to test code that receives data from another step.')}</p>}
      {hasRunSample && edited && <button type="button" className="btn btn-sm" onClick={() => onChange()}>
        {t('Use input from last run')}
      </button>}
      <textarea id="workbench-input" className="mono" rows={4} value={input} aria-label={t('Sample input JSON')}
        onChange={(event) => onChange(event.target.value)} />
    </>}
  </div>;
}

function CodeParameter({ node, runError }: { node: WorkflowNode; runError?: string }) {
  const { t } = useI18n();
  const updateConfigField = useFlow((state) => state.updateConfigField);
  const field = sourceField(node);
  const value = String(node.data?.config?.[field] ?? '');
  const runLine = failingLineOf(runError);
  const language = editorLanguageFor(field, 'textarea', node.data?.config);

  // What the engine says about the code as it stands, without running it.
  const [check, setCheck] = useState<{ ok: boolean; message?: string; line?: number; column?: number }>();
  const [checking, setChecking] = useState(false);

  const validate = useCallback(
    async (source: string) => {
      if (language !== 'javascript' && language !== 'python') return;
      setChecking(true);
      try {
        setCheck(await validateCode(language, source));
      } catch {
        // A failed check is not a failed step. Saying nothing beats claiming
        // somebody's code is broken because a request did not land.
        setCheck(undefined);
      } finally {
        setChecking(false);
      }
    },
    [language],
  );

  // Live, debounced. Long enough not to ask on every keystroke, short enough to
  // land before you have moved on.
  useEffect(() => {
    if (value.trim() === '') {
      setCheck(undefined);
      return undefined;
    }
    const timer = setTimeout(() => void validate(value), 700);
    return () => clearTimeout(timer);
  }, [value, validate]);

  // A syntax error wins: until it parses, the last run's failure is about code
  // that no longer exists.
  const markers = (() => {
    if (check && !check.ok && check.line) {
      return [{ line: check.line, column: check.column, message: check.message ?? 'will not parse' }];
    }
    if (runLine) {
      return [{ line: runLine, message: runError ?? 'this line failed' }];
    }
    return [];
  })();

  return <div className="field">
    <span className="field-label">{t('Code')}</span>
    <CodeEditor id="workbench-code" ariaLabel={t('Code')} value={value}
      onChange={(next) => updateConfigField(node.id, field, next === '' ? undefined : next)}
      language={language} minLines={12} maxLines={28} markers={markers} />
    <div className="workbench-actions">
      <button type="button" className="btn btn-quiet" onClick={() => void validate(value)} disabled={checking || value.trim() === ''}>
        {t(checking ? 'Checking' : 'Validate')}
      </button>
      {check && <span className={check.ok ? 'check-ok' : 'check-bad'} role="status">
        {check.ok ? t('Parses') : verdictText(check)}
      </span>}
    </div>
  </div>;
}

/** A standalone test has no upstream state. Strip mapped code input from the temporary graph only. */
function planTest(node: WorkflowNode, logs: RunLog[]) {
  const config = node.data.config ?? {};
  const mapping = config.inputData ?? config.input;
  if (node.type !== 'code' || !UPSTREAM_REF.test(JSON.stringify(mapping ?? null))) {
    return { testNode: node, mappedCode: false, runSample: undefined };
  }
  const testConfig = { ...config };
  delete testConfig.inputData;
  delete testConfig.input;
  return { testNode: { ...node, data: { ...node.data, config: testConfig } }, mappedCode: true, runSample: sampleFromRun(mapping, logs) };
}

export function NodeDetails({ node, entry, catalogue, onClose, onSave, logs, busy, replay }: {
  node: WorkflowNode;
  entry: CatalogueEntry | undefined;
  catalogue: CatalogueEntry[];
  onClose(): void;
  onSave(): Promise<string | undefined>;
  logs: RunLog[];
  busy?: boolean;
  replay?: boolean;
}) {
  const { locale, t } = useI18n();
  const flow = useFlow();
  const isCode = node.type === 'code';
  const config = node.data.config ?? {};
  const { testNode, mappedCode, runSample } = planTest(node, logs);
  const needsUpstream = UPSTREAM_REF.test(JSON.stringify(testNode.data.config ?? {}));
  const canTest = entry?.category !== 'trigger' && node.type !== 'signal';
  const [sampleDraft, setInput] = useState<string>();
  const [resultRequest, setResultRequest] = useState(0);
  const input = sampleDraft ?? (mappedCode ? formatData(runSample) : '{}');
  const test = useTestRun(testNode, () => flow.workflowId && !flow.dirty ? Promise.resolve(flow.workflowId) : onSave());
  const latest = lastOutput(logs, node.id);
  const runLabel = t(replay ? 'Replay output' : 'Latest workflow run');

  const runButton = canTest && <button type="button" className="btn btn-primary" onClick={() => {
    setResultRequest((request) => request + 1);
    test.run(input).catch(() => undefined);
  }}
    disabled={busy || test.phase === 'running' || needsUpstream || (mappedCode && !input.trim())}>
    {t(test.phase === 'running' ? 'Running' : 'Run this step')}
  </button>;
  const saveButton = <button type="button" className="btn" disabled={busy || !flow.dirty || test.phase === 'running'}
    onClick={() => onSave().catch(() => undefined)}>{t('Save draft')}</button>;

  return (
    <Modal title={stepDisplayName(node.type, node.data?.label, entry, locale)} onClose={onClose} fullscreen
      headerActions={<>{runButton}{saveButton}</>}>
      <SetupPanel node={node} entry={entry} catalogue={catalogue} details={{
        code: isCode && <CodeParameter node={node} runError={test.nodeLog?.error?.message} />,
        resultRequest,
        controls: (parameters) => <NodeSettings node={node} entry={entry} onClose={onClose}>{parameters}</NodeSettings>,
        input: (sources, onInsert) => <>
          {sources.length > 0 && <p className="help">{t('Drag a field into a parameter, or focus the parameter and click the field.')}</p>}
          <VariablePalette sources={sources.map((source) => {
            const output = lastOutput(logs, source.nodeId)?.output;
            return output === undefined ? source : withObservedVariables(source, output);
          })} onInsert={onInsert} draggable />
          {sources.map((source) => {
            const output = lastOutput(logs, source.nodeId)?.output;
            return output === undefined ? null : <details className="io-region" key={source.nodeId}>
              <summary>{source.label} · {runLabel}</summary>
              <RunDataView data={output} />
            </details>;
          })}
          {canTest && <TestSampleInput input={input} edited={sampleDraft !== undefined} hasRunSample={runSample !== undefined}
            mappedCode={mappedCode} needsUpstream={needsUpstream} onChange={setInput} />}
        </>,
        output: <>
          {test.phase !== 'idle' && <div className="test-result">
            <h4>{t('Single-step test')}</h4>
            {test.message && <p className="field-error" role="alert">{testMessage(test.message, t)}</p>}
            {test.status && <p role="status">{t('Run {status}', { status: statusText(test.status, t) })}</p>}
            <StepResult log={test.nodeLog} />
          </div>}
          {latest ? <div className="test-result">
            <h4>{runLabel}</h4>
            <StepResult log={latest} />
          </div> : test.phase === 'idle' && <div className="node-output-empty">
            <p className="help">{t(canTest && !needsUpstream ? 'Run this step to preview its output.' : 'Run the workflow to see output from this step.')}</p>
          </div>}
          {!isCode && <details className="io-region">
            <summary>{t('What this step sends')}</summary>
            <p className="help">{t("This step's configuration, as it will be sent.")}</p>
            <pre className="mono test-preview" data-testid="test-sends">{formatData(config.params ?? config)}</pre>
          </details>}
        </>,
      }} />
    </Modal>
  );
}

function testMessage(message: string, t: ReturnType<typeof useI18n>['t']) {
  switch (message) {
    case 'Could not load this run.':
    case 'Input must be valid JSON.':
    case 'Sample input must be a JSON object.':
    case 'Sample values containing expressions must be passed in a JSON object.':
    case 'save the workflow first':
    case 'could not start the test run':
      return t(message);
    default:
      return message;
  }
}
