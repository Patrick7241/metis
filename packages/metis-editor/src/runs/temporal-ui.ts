/*
 * Copyright 2026 Seillen Ltd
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

export function temporalWebUiHref(
  target?: { namespace: string; workflowId: string; runId: string },
  configured = import.meta.env.VITE_TEMPORAL_UI_URL as string | undefined,
  hostname = globalThis.location?.hostname,
): string | undefined {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname ?? '');
  const base = configured ?? (local ? `http://${hostname}:8233` : undefined);
  if (!base) return undefined;
  try {
    const url = new URL(base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return undefined;
    url.search = '';
    url.hash = '';
    if (target) {
      const { namespace, workflowId, runId } = target;
      url.pathname = `${url.pathname.replace(/\/$/, '')}/namespaces/${encodeURIComponent(namespace)}/workflows/${encodeURIComponent(workflowId)}/${encodeURIComponent(runId)}/history`;
    }
    return url.href;
  } catch {
    return undefined;
  }
}