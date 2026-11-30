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

/** A completed HTTP step may still have a failed response. */
export function httpErrorOf(output: unknown): string | undefined {
  if (!output || typeof output !== 'object') return undefined;
  const result = output as { ok?: boolean; status?: number; data?: { message?: unknown; error?: unknown } };
  const failed = result.ok === false || (typeof result.status === 'number' && result.status >= 400);
  if (!failed) return undefined;
  const detail = result.data?.message ?? result.data?.error;
  return typeof detail === 'string'
    ? `${result.status ?? ''} ${detail}`.trim()
    : `The request returned ${result.status ?? 'an error'}.`;
}

/** Count the visible rows and payload size, not the omitted rows. */
export function outputSize(output: unknown): { rows?: number; kb: string; truncated: boolean } | undefined {
  if (output === undefined || output === null) return undefined;
  let json: string;
  try { json = JSON.stringify(output); } catch { return undefined; }
  if (!json) return undefined;
  const bytes = new TextEncoder().encode(json).length;
  const result = output as { rowCount?: number; truncated?: boolean; rows?: unknown[] };
  let rows: number | undefined;
  if (typeof result.rowCount === 'number') rows = result.rowCount;
  else if (Array.isArray(result.rows)) rows = result.rows.length;
  const kb = (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0);
  return { rows, kb, truncated: result.truncated === true };
}