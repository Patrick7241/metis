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
 * "From a sample request": on a trigger node, paste an example body and its
 * keys become the step's declared outputs so downstream steps can reference
 * them in the variable picker. A webhook nests its body (`data.body.<key>`),
 * so its keys are prefixed; an api workflow seeds the body directly.
 */
import { useMemo, useState } from 'react';
import type { WorkflowNode } from '../../api.js';
import { useFlow } from '../../flow-store.js';
import { useI18n } from '../../i18n.js';
import { inferSampleOutputs, outputsFromRows } from './sample-outputs.js';

/** Entry steps with author-declared runtime payloads. */
const SAMPLEABLE = new Set(['webhookconfig', 'apiconfig', 'signal']);

export function isSampleable(nodeType: string): boolean {
  return SAMPLEABLE.has(nodeType.toLowerCase());
}

/** Existing declared-output keys, read back so a reopen shows what was applied. */
function declaredKeys(node: WorkflowNode): string[] {
  const outputs = node.data?.outputs;
  if (!Array.isArray(outputs)) return [];
  const keys: string[] = [];
  for (const spec of outputs) {
    const rows = (spec as { manualData?: { key?: string }[] })?.manualData;
    for (const row of rows ?? []) if (row?.key) keys.push(row.key);
  }
  return keys;
}

export function SampleRequest({ node }: { node: WorkflowNode }) {
  const { t } = useI18n();
  const flow = useFlow();
  const isSignal = node.type === 'signal';
  const prefix = node.type === 'webhookconfig' ? 'body.' : '';
  const [sample, setSample] = useState('');
  const applied = useMemo(() => declaredKeys(node), [node]);
  const { rows, error } = inferSampleOutputs(sample, prefix);
  const errId = error ? 'sample-req-err' : undefined;

  const apply = () => {
    flow.updateOutputs(node.id, outputsFromRows(rows));
    setSample('');
  };
  const clear = () => flow.updateOutputs(node.id, []);

  return (
    <div className="sample-req" data-testid="sample-request">
      <p className="io-hint">
        {t(isSignal ? 'Declare the fields this signal receives so the next step can select them.'
          : 'Paste an example request. Its fields become variables the next steps can use.')}
      </p>
      <div className="field">
        <label htmlFor="sample-req-input">{t(isSignal ? 'Example signal (JSON)' : 'Example body (JSON)')}</label>
        <textarea
          id="sample-req-input"
          className="mono"
          rows={4}
          value={sample}
          placeholder={isSignal ? '{"text":"你好"}' : '{\n  "firstName": "Ada",\n  "email": "ada@example.com"\n}'}
          aria-invalid={error ? true : undefined}
          aria-describedby={errId}
          onChange={(event) => setSample(event.target.value)}
        />
        {error && (
          <div className="field-error" id={errId} role="alert">
            {t(error)}
          </div>
        )}
      </div>
      {rows.length > 0 && (
        <ul className="sample-preview" aria-label={t('Detected fields')}>
          {rows.map((row) => (
            <li key={row.key}>
              <span className="ref-name">{row.key}</span>
              <span className="ref-type">{row.type}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="sample-actions">
        <button type="button" className="btn-ghost" disabled={rows.length === 0} onClick={apply}>
          {t('Use these fields')}
        </button>
        {applied.length > 0 && (
          <button type="button" className="btn-ghost" onClick={clear}>
            {t('Clear {count}', { count: applied.length })}
          </button>
        )}
      </div>
      {applied.length > 0 && (
        <p className="io-hint" data-testid="sample-applied">
          {t('Declared: {fields}', { fields: applied.join(', ') })}
        </p>
      )}
    </div>
  );
}
