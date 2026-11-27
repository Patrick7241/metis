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
import { useState } from 'react';
import { useI18n } from '../i18n.js';
import { Icon } from '../ui/Icon.js';
import type { VisibilityField } from './temporal-api.js';
import { RUN_SEARCH_FIELDS, isVisibilityField } from './use-run-explorer.js';

export function RunSearch({ field = 'workflowId', value = '', onSearch }: {
  field?: VisibilityField;
  value?: string;
  onSearch(field: VisibilityField, value: string): void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState(field);
  const [text, setText] = useState(value);
  return (
    <form className="run-search" role="search" aria-label={t('Search executions')} onSubmit={(event) => {
      event.preventDefault();
      onSearch(kind, text);
    }}>
      <select aria-label={t('Search field')} value={kind} onChange={(event) => {
        const next = event.target.value;
        if (isVisibilityField(next)) setKind(next);
      }}>
        {Object.entries(RUN_SEARCH_FIELDS).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
      </select>
      <label className="console-search">
        <Icon name="search" size={16} />
        <input type="search" value={text} onChange={(event) => setText(event.target.value)}
          aria-label={t('Exact match')} placeholder={t('Exact ID or type')} spellCheck={false} autoComplete="off" maxLength={1000} />
      </label>
      <button type="submit" className="btn btn-sm">{t('Search')}</button>
      {value && <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
        setText(''); onSearch(kind, '');
      }}>{t('Clear search')}</button>}
    </form>
  );
}