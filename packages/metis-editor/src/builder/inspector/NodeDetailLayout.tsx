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
import { useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n.js';
import { insertAtCursor, isReferenceTarget, REFERENCE_DRAG_TYPE } from './insert-reference.js';

const panes = [
  { id: 'input', label: 'Node input' },
  { id: 'parameters', label: 'Node parameters' },
  { id: 'output', label: 'Node output' },
] as const;

export function NodeDetailLayout({ input, parameters, output, resultRequest }: Record<(typeof panes)[number]['id'], ReactNode> & { resultRequest: number }) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<{ pane: (typeof panes)[number]['id']; request: number }>({ pane: 'parameters', request: 0 });
  const active = resultRequest === selection.request ? selection.pane : 'output';
  return <div className="node-detail" data-visible={active}>
    <div className="node-detail-tabs" role="group" aria-label={t('Step sections')}>
      {panes.map(({ id, label }) => <button key={id} type="button" className="btn btn-sm" aria-pressed={active === id}
        onClick={() => setSelection({ pane: id, request: resultRequest })}>{t(label)}</button>)}
    </div>
    <section className="node-detail-pane node-detail-input" data-pane="input" aria-label={t('Node input')}>
      <h3>{t('Node input')}</h3>
      {input}
    </section>
    <section className="node-detail-pane node-detail-parameters" data-pane="parameters" aria-label={t('Node parameters')}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(REFERENCE_DRAG_TYPE) || !isReferenceTarget(event.target as Element)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }} onDrop={(event) => {
        const target = event.target as Element;
        const reference = event.dataTransfer.getData(REFERENCE_DRAG_TYPE);
        if (!reference || !isReferenceTarget(target)) return;
        event.preventDefault();
        insertAtCursor(target, reference);
      }}>
      <h3>{t('Node parameters')}</h3>
      {parameters}
    </section>
    <section className="node-detail-pane node-detail-output" data-pane="output" aria-label={t('Node output')}>
      <h3>{t('Node output')}</h3>
      {output}
    </section>
  </div>;
}