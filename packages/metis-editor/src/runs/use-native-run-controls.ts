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
import { ApiError, type TemporalExecution } from '../api.js';
import { useI18n } from '../i18n.js';
import { stopNativeRun } from './temporal-api.js';

export function useNativeRunControls(refresh: () => Promise<void>) {
  const { t } = useI18n();
  const [nativeBusy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ action: 'cancel' | 'terminate'; id: string; runId: string; error?: string }>();

  const stop = async (action: 'cancel' | 'terminate', { workflowId, runId }: TemporalExecution) => {
    const target = `${workflowId}\nRun ID: ${runId}`;
    const question = t(action === 'terminate'
      ? 'Terminate {target}? This stops the run immediately without cleanup.'
      : 'Request cancellation of {target}? The workflow can handle the request before it stops.', { target });
    if (!window.confirm(question)) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      await stopNativeRun(action, workflowId, runId);
      setFeedback({ action, id: workflowId, runId });
    } catch (cause) {
      setFeedback({ action, id: workflowId, runId, error: cause instanceof ApiError ? cause.message : '' });
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  let nativeFeedback: { failed: boolean; text: string } | undefined;
  if (feedback) {
    const { action, id, runId, error } = feedback;
    const label = t(action === 'cancel' ? 'Cancel' : 'Terminate');
    const successMessage = action === 'cancel' ? 'Cancellation requested for {id} ({runId}).' : 'Termination requested for {id} ({runId}).';
    nativeFeedback = {
      failed: error !== undefined,
      text: error === undefined ? t(successMessage, { id, runId })
        : t('{action} failed for {id}: {detail}.', { action: label, id, detail: error || t('request failed') }),
    };
  }
  return { nativeBusy, nativeFeedback, stop };
}