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
 * "What it receives": the variables every upstream step passes in, grouped by
 * source and shown as chips. Clicking a chip drops its `{{node-...}}` reference
 * into the config field you were editing (or copies it if none is focused).
 * The chip's mousedown is prevented so focusing it never steals focus from the
 * field being filled - the classic insert-into-last-field pattern.
 */
import { useRef, useState } from 'react';
import type { UpstreamSource } from './upstream-variables.js';
import { useI18n } from '../../i18n.js';
import { activeInsertHandle, REFERENCE_DRAG_TYPE, type InsertHandle } from './insert-reference.js';

export function VariablePalette({
  sources,
  onInsert,
  draggable,
}: {
  sources: UpstreamSource[];
  onInsert(reference: string, editor?: InsertHandle): void;
  draggable?: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const pointerEditor = useRef<InsertHandle | undefined>(undefined);
  if (sources.length === 0) {
    return (
      <p className="io-empty">{t('Connect a step into this one and its data will appear here to use.')}</p>
    );
  }
  const canFilter = sources.reduce((count, source) => count + source.variables.length, 0) > 8;
  const search = canFilter ? query.trim().toLowerCase() : '';
  const visible = search ? sources.map((source) => ({ ...source, variables: source.variables.filter((variable) =>
    `${source.label} ${variable.key}`.toLowerCase().includes(search)) })).filter((source) => source.variables.length > 0) : sources;
  return (
    <div className="io-list var-palette">
      {canFilter && <div className="field" data-no-reference>
        <label htmlFor="upstream-field-search">{t('Find upstream fields')}</label>
        <input type="search" id="upstream-field-search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>}
      {!visible.length && <p className="io-empty">{t('No matching fields.')}</p>}
      {visible.map((source) => (
        <div className="io-source" key={source.nodeId}>
          <div className="io-source-name">{source.label}</div>
          <div className="chips">
            {source.variables.map((variable) => (
              <button
                key={variable.reference}
                type="button"
                className={`ref-chip cat-${source.category}`}
                title={variable.preview ?? t('Insert {reference}', { reference: variable.reference })}
                aria-label={t('Insert {step} {field}', { step: source.label, field: variable.key })}
                draggable={draggable}
                onPointerDown={() => { pointerEditor.current = activeInsertHandle(); }}
                onDragStart={draggable ? (event) => {
                  pointerEditor.current = undefined;
                  event.dataTransfer.effectAllowed = 'copy';
                  event.dataTransfer.setData(REFERENCE_DRAG_TYPE, variable.reference);
                } : undefined}
                onMouseDown={draggable ? undefined : (event) => event.preventDefault()}
                onClick={(event) => {
                  onInsert(variable.reference, event.detail > 0 ? pointerEditor.current : undefined);
                  pointerEditor.current = undefined;
                }}
              >
                <span className="ref-name">{variable.key}</span>
                {variable.type && <span className="ref-type">{variable.type}</span>}
                {variable.preview !== undefined && <span className="ref-preview">{variable.preview}</span>}
                <span className="ref-copy" aria-hidden="true">
                  {t('Use')}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
