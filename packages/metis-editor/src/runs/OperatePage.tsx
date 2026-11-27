/*
 * Copyright 2026 Seillen Ltd
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useI18n } from '../i18n.js';
import { toast } from '../toast-store.js';
import { ConsoleHeader } from '../ui/ConsoleHeader.js';
import { Icon } from '../ui/Icon.js';
import { ArchiveSection } from './ArchiveSection.js';
import { OperateSummaryStrip, SchedulePanel, type ScheduleRow } from './OperateResources.js';
import { RunExplorerPanel } from './RunExplorerPanel.js';
import { getOperateSummary, type OperateSummary } from './temporal-api.js';
import { temporalWebUiHref } from './temporal-ui.js';
import { useRunExplorer } from './use-run-explorer.js';

const RESOURCE_POLL_MS = 30000;

function useOperateResources() {
  const [summary, setSummary] = useState<OperateSummary>();
  const [schedules, setSchedules] = useState<{ rows: ScheduleRow[]; loading: boolean; error: boolean }>({ rows: [], loading: true, error: false });
  const revision = useRef(0);
  const refresh = useCallback(() => {
    const request = ++revision.current;
    setSchedules((old) => ({ ...old, loading: true }));
    getOperateSummary().then(
      (value) => { if (request === revision.current) setSummary(value); },
      () => { if (request === revision.current) setSummary(undefined); },
    );
    api.operateSchedules().then(
      ({ items }) => { if (request === revision.current) setSchedules({ rows: items, loading: false, error: false }); },
      () => { if (request === revision.current) setSchedules((old) => ({ ...old, loading: false, error: true })); },
    );
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, RESOURCE_POLL_MS);
    return () => { revision.current++; clearInterval(timer); };
  }, [refresh]);
  return { summary, schedules, refresh };
}

export function OperatePage() {
  const { t } = useI18n();
  const explorer = useRunExplorer();
  const resources = useOperateResources();
  const [busySchedule, setBusySchedule] = useState<string>();
  const temporal = temporalWebUiHref();

  const toggleSchedule = async (row: ScheduleRow) => {
    setBusySchedule(row.scheduleId);
    try {
      if (row.paused) await api.resumeSchedule(row.workflowId);
      else await api.pauseSchedule(row.workflowId);
      resources.refresh();
    } catch {
      toast.error(t(row.paused ? 'Could not resume {id}' : 'Could not pause {id}', { id: row.workflowId }));
    } finally {
      setBusySchedule(undefined);
    }
  };

  return (
    <main className="shell-main operate-page console-page" aria-label={t('Operate')}>
      <ConsoleHeader area={t('Operations')} icon="play" title={t('Operate')}
        description={t('Inspect native and Metis runs in this namespace. Managed schedules and the Metis archive are separate below.')}
      >
        {temporal && <a className="btn" href={temporal} target="_blank" rel="noreferrer"><Icon name="external" size={15} /> {t('Temporal Web UI')}</a>}
        <button type="button" className="btn btn-icon" aria-label={t('Refresh')} title={t('Refresh')} onClick={() => {
          explorer.reload(); resources.refresh();
        }}><Icon name="refresh" size={16} /></button>
      </ConsoleHeader>

      <RunExplorerPanel explorer={explorer} namespace={resources.summary?.namespace} refreshResources={resources.refresh} />

      <OperateSummaryStrip summary={resources.summary} />
      <SchedulePanel {...resources.schedules} busy={busySchedule} toggle={(row) => void toggleSchedule(row)} />
      <ArchiveSection />
    </main>
  );
}