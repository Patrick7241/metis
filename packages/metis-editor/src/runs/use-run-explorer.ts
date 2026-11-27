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
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { ApiError } from '../api.js';
import type { Message } from '../i18n.js';
import { joinRoom, onWorkflowEvent } from '../socket.js';
import { listTemporalExecutions, type VisibilityField } from './temporal-api.js';

export const STATUS_FILTERS = ['All', 'Running', 'Waiting', 'Completed', 'Failed', 'Terminated', 'Canceled', 'TimedOut', 'ContinuedAsNew'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export const RUN_SEARCH_FIELDS = { workflowId: 'Workflow ID', runId: 'Run ID', workflowType: 'Workflow Type' } as const;
export const isVisibilityField = (value: string | null): value is VisibilityField => value !== null && Object.hasOwn(RUN_SEARCH_FIELDS, value);
export const isStatusFilter = (value: unknown): value is StatusFilter => STATUS_FILTERS.some((status) => status === value);

export function statusMessage(status: StatusFilter): Message {
  if (status === 'TimedOut') return 'Timed out';
  if (status === 'ContinuedAsNew') return 'Continued as new';
  return status;
}

const serverStatusFor = (status: StatusFilter) => {
  if (status === 'All') return undefined;
  return status === 'Waiting' ? 'Running' : status;
};

type Page = Awaited<ReturnType<typeof listTemporalExecutions>>;
type PageState = { key: string; loading: boolean; page?: Page; error?: Message };
type CursorTrail = (string | null)[];
const POLL_MS = 15000;

function readTrail(state: unknown): CursorTrail | undefined {
  const trail = (state as { runPageTrail?: unknown } | null)?.runPageTrail;
  return Array.isArray(trail) && trail.every((cursor) => cursor === null || typeof cursor === 'string') ? trail : undefined;
}

/** The URL is the source of truth for status/search and the exact visible page. */
export function useRunExplorer(limit?: number) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const status = params.get('status');
  const filter = isStatusFilter(status) ? status : 'All';
  const selectedField = params.get('field');
  const value = params.get('value') || undefined;
  const field = value && isVisibilityField(selectedField) ? selectedField : undefined;
  const cursor = params.get('cursor') || undefined;
  const trail = cursor ? readTrail(location.state) : [];
  const key = JSON.stringify([filter, field, value, cursor, limit]);
  const [result, setResult] = useState<PageState>();
  const request = useRef(0);
  const activeKey = useRef(key);

  const reload = useCallback(async () => {
    // An action begun on a previous page can complete after navigation.
    if (activeKey.current !== key) return;
    const version = ++request.current;
    setResult((old) => ({ key, loading: true, page: old?.key === key ? old.page : undefined }));
    try {
      const page = await listTemporalExecutions({ status: serverStatusFor(filter), field, value, cursor, limit });
      if (version === request.current) setResult({ key, loading: false, page });
    } catch (error) {
      if (version !== request.current) return;
      const message = error instanceof ApiError && error.status === 400
        ? 'Invalid search or expired page. Check the filter or refresh.' : 'Could not reach Temporal.';
      setResult((old) => ({ key, loading: false, page: old?.page, error: message }));
    }
  }, [key, filter, field, value, cursor, limit]);

  useEffect(() => {
    activeKey.current = key;
    void reload();
    // Do not move a page boundary while someone is paging through the past.
    const auto = cursor ? undefined : () => { if (!document.hidden) void reload(); };
    const leave = auto && joinRoom('tenant:t1:workflows');
    const off = auto && onWorkflowEvent((event) => { if (event.name?.startsWith('workflow.execution.')) auto(); });
    const timer = auto && setInterval(auto, POLL_MS);
    return () => {
      activeKey.current = '';
      request.current++;
      off?.(); leave?.(); clearInterval(timer);
    };
  }, [cursor, key, reload]);

  const change = (updates: Record<string, string | undefined>, nextTrail?: CursorTrail) => {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries(updates)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    setParams(next, { state: { runPageTrail: nextTrail } });
  };
  const current = result?.key === key ? result : undefined;
  const nextCursor = current?.page?.cursor;
  const rows = current?.page?.items ?? [];
  return {
    filter, field, value: field ? value : undefined,
    loading: current?.loading ?? true, error: current?.error,
    hasPage: current?.page !== undefined,
    rows: filter === 'Waiting' ? rows.filter((item) => item.runState === 'waiting') : rows,
    reload,
    setFilter: (filter: StatusFilter) => change({ status: filter === 'All' ? undefined : filter, cursor: undefined }),
    search: (field: VisibilityField, value: string) => change({ field: value ? field : undefined, value, cursor: undefined }),
    back: cursor ? () => change({ cursor: trail?.at(-1) ?? undefined }, trail?.slice(0, -1)) : undefined,
    next: nextCursor && nextCursor !== cursor ? () => change({ cursor: nextCursor }, trail ? [...trail, cursor ?? null] : undefined) : undefined,
    pageNumber: trail ? trail.length + 1 : undefined,
    returnState: { from: location.pathname + location.search, fromState: location.state },
  };
}