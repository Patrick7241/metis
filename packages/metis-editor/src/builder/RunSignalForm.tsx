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
import { useState } from 'react';
import { api, type WorkflowNode } from '../api.js';
import { useI18n, type Message } from '../i18n.js';
import { declaredOutputFields, type DeclaredOutputField } from './inspector/sample-outputs.js';

const INITIAL_VALUE: Record<string, string> = { string: '', boolean: 'false', number: '', object: '{}', array: '[]', null: 'null' };

function fieldValue(field: DeclaredOutputField, raw: string | undefined): unknown {
  const value = raw ?? INITIAL_VALUE[field.type] ?? '';
  if (field.type === 'string') return value;
  const parsed: unknown = JSON.parse(value);
  if (field.type === 'object' && parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  if (field.type === 'array' && Array.isArray(parsed)) return parsed;
  if (field.type === 'null' && parsed === null) return parsed;
  if (field.type === 'number' && typeof parsed === 'number' && Number.isFinite(parsed)) return parsed;
  if (field.type === 'boolean' && typeof parsed === 'boolean') return parsed;
  throw new Error('Invalid field value');
}

export function RunSignalForm({ executionId, signalType, node, onSubmitted }: {
  executionId: string;
  signalType: string;
  node?: WorkflowNode;
  onSubmitted(): void;
}) {
  const { t } = useI18n();
  const fields = declaredOutputFields(node);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'fields' | 'json'>('fields');
  const [json, setJson] = useState('{}');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<Message>();
  const [invalidField, setInvalidField] = useState<string>();
  const useFields = fields.length > 0 && mode === 'fields';
  const blocked = state !== 'idle';
  const edit = (field: string, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setInvalidField(undefined);
    setError(undefined);
  };
  const buildFields = () => fields.map((field) => {
    try { return [field.key, fieldValue(field, Object.hasOwn(draft, field.key) ? draft[field.key] : undefined)] as const; }
    catch (cause) { setInvalidField(field.key); throw cause; }
  });
  const send = async () => {
    let payload: unknown;
    try {
      payload = useFields ? Object.fromEntries(buildFields()) : JSON.parse(json);
    } catch {
      setError(useFields ? 'Check the highlighted signal field.' : 'payload must be JSON');
      return;
    }
    setError(undefined);
    setState('sending');
    try {
      await api.signalExecution(executionId, signalType, payload);
      setState('sent');
      onSubmitted();
    } catch {
      setError('Could not send the signal. Check the run status before trying again.');
      setState('idle');
    }
  };

  return <form className="builder-signal-form" onSubmit={(event) => {
    event.preventDefault();
    if (!blocked) send().catch(() => undefined);
  }}>
    <div className="builder-signal-header">
      <strong>{t('waiting for signal: {name}', { name: signalType })}</strong>
      {fields.length > 0 && <button type="button" className="btn btn-sm btn-quiet" disabled={blocked} onClick={() => {
        if (useFields) {
          try { setJson(JSON.stringify(Object.fromEntries(buildFields()), null, 2)); }
          catch { setInvalidField(undefined); }
        }
        setError(undefined);
        setMode(useFields ? 'json' : 'fields');
      }}>{t(useFields ? 'Edit JSON' : 'Use fields')}</button>}
    </div>
    {useFields ? <div className="builder-signal-fields">
      {fields.map((field, index) => {
        const id = `builder-signal-field-${index}`;
        const value = (Object.hasOwn(draft, field.key) ? draft[field.key] : undefined) ?? INITIAL_VALUE[field.type] ?? '';
        const label = fields.length === 1 && field.key === 'text' && field.type === 'string' ? t('Text to send') : field.key;
        return <div className="field" key={field.key}>
          <label htmlFor={id}>{label}</label>
          <SignalField field={field} id={id} value={value} disabled={blocked} invalid={invalidField === field.key} onChange={(next) => edit(field.key, next)} />
        </div>;
      })}
    </div> : <div className="field">
      <label htmlFor="builder-signal-payload">{t('Signal payload (JSON)')}</label>
      <textarea id="builder-signal-payload" className="mono" rows={3} value={json} disabled={blocked}
        onChange={(event) => { setJson(event.target.value); setError(undefined); }} />
    </div>}
    <div className="builder-signal-actions">
      <button type="submit" className="btn btn-primary" disabled={blocked}>{t(state === 'sending' ? 'Sending…' : 'Send signal')}</button>
      {state === 'sent' && <span role="status">{t('Signal submitted. Waiting for the run to resume.')}</span>}
    </div>
    {error && <p className="field-error" role="alert">{t(error)}</p>}
  </form>;
}

function SignalField({ field, id, value, disabled, invalid, onChange }: {
  field: DeclaredOutputField; id: string; value: string; disabled: boolean; invalid: boolean; onChange(value: string): void;
}) {
  const { t } = useI18n();
  if (field.type === 'boolean') return <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
    <option value="false">{t('False')}</option><option value="true">{t('True')}</option>
  </select>;
  if (field.type === 'object' || field.type === 'array') return <textarea id={id} rows={2} className="mono" value={value}
    disabled={disabled} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.value)} />;
  return <input id={id} type={field.type === 'number' ? 'number' : 'text'} step={field.type === 'number' ? 'any' : undefined}
    readOnly={field.type === 'null'} value={value} disabled={disabled} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.value)} />;
}