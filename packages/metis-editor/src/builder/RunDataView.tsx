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
import type { RunLog } from '../api.js';
import { useI18n } from '../i18n.js';
import { toast } from '../toast-store.js';
import { httpErrorOf, outputSize } from './inspector/test-result.js';

const DISPLAY_ROWS = 30;
const DISPLAY_COLUMNS = 20;

export function formatData(data: unknown): string {
  return JSON.stringify(data, null, 2) ?? '';
}

function tableData(data: unknown) {
  const rows: unknown = Array.isArray(data) ? data : (data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows) || !rows.length || !rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))) return;
  const sample = rows.slice(0, DISPLAY_ROWS) as Record<string, unknown>[];
  const columns = [...new Set(sample.flatMap(Object.keys))];
  if (!columns.length) return;
  return { sample, columns: columns.slice(0, DISPLAY_COLUMNS), limited: rows.length > DISPLAY_ROWS || columns.length > DISPLAY_COLUMNS };
}

export function RunDataView({ data }: { data: unknown }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'json' | 'table'>('json');
  const table = tableData(data);
  const showTable = Boolean(table && mode === 'table');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatData(data));
      toast.success(t('Copied'));
    } catch {
      toast.error(t('Could not copy data.'));
    }
  };
  return <div className="run-data-view">
    <div className="run-data-tools">
      {table && <>
        <button type="button" className="btn btn-sm" aria-pressed={!showTable} onClick={() => setMode('json')}>JSON</button>
        <button type="button" className="btn btn-sm" aria-pressed={showTable} onClick={() => setMode('table')}>{t('Table')}</button>
      </>}
      <button type="button" className="btn btn-sm btn-quiet" onClick={() => copy().catch(() => undefined)}>{t('Copy JSON')}</button>
    </div>
    {showTable && table ? <>
      <div className="run-data-scroll" tabIndex={0} role="region" aria-label={t('Output table')}>
        <table className="run-data-table">
          <thead><tr>{table.columns.map((key) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
          <tbody>{table.sample.map((row, index) => <tr key={index}>
            {table.columns.map((key) => <td key={key}>{Object.hasOwn(row, key) ? formatData(row[key]) : '—'}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      {table.limited && <p className="help">{t('Preview limited to 30 rows and 20 columns. Switch to JSON for all recorded data.')}</p>}
    </> : <pre className="mono test-output">{formatData(data)}</pre>}
  </div>;
}

export function StepResult({ log }: { log?: RunLog }) {
  const { t } = useI18n();
  const failure = httpErrorOf(log?.output);
  const size = outputSize(log?.output);
  let sizeLabel = size && `${size.kb} KB`;
  if (size?.rows !== undefined) {
    sizeLabel = t(size.rows === 1 ? '{count} row · {size} KB' : '{count} rows · {size} KB', { count: size.rows, size: size.kb });
  }
  return <>
    {failure && <p className="field-error" role="alert">{failure}</p>}
    {sizeLabel && <p className="test-size">{sizeLabel}</p>}
    {size?.truncated && <p className="field-warn" role="status">
      {t('Showing the first {count} rows - the free step caps results at ~1,000 rows / 256 KB so they fit through the workflow. Larger datasets run in Helix.', { count: size.rows ?? 0 })}
    </p>}
    {log?.output !== undefined && <RunDataView data={log.output} />}
    {log?.error && <pre className="mono test-output test-output-error">{log.error.message ?? formatData(log.error)}</pre>}
  </>;
}