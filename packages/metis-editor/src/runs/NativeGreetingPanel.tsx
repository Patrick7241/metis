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
import { useState, type FormEvent } from 'react';
import { ApiError } from '../api.js';
import { replyToNativeGreeting, type NativeGreetingConversation } from './temporal-api.js';
import { useI18n, type Message } from '../i18n.js';

const MAX_REPLY_LENGTH = 500;
const replyErrors: Partial<Record<number, Message>> = {
  400: 'Enter an approval reply of 1 to 500 characters.',
  409: 'This run is no longer waiting for a reply. Refresh its status.',
  501: 'Reply submission is not supported on this instance.',
};

export function NativeGreetingPanel({ conversation, workflowId, runId, onRefresh }: {
  conversation: NativeGreetingConversation;
  workflowId: string;
  runId: string;
  onRefresh: () => void;
}) {
  const { t } = useI18n();
  const [reply, setReply] = useState('');
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<Message>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = reply.trim();
    if (!text || text.length > MAX_REPLY_LENGTH || pending || submitted) return;
    setPending(true);
    setError(undefined);
    try {
      await replyToNativeGreeting(workflowId, runId, text);
      setSubmitted(true);
      onRefresh();
    } catch (cause) {
      const message = cause instanceof ApiError ? replyErrors[cause.status] : undefined;
      setError(message ?? 'Could not confirm submission. Refresh the run before trying again.');
    } finally {
      setPending(false);
    }
  }

  if (conversation.stage === 'completed') {
    return (
      <section className="ov-card native-greeting-panel" aria-labelledby="native-dialogue-title">
        <h2 id="native-dialogue-title">{t('Final dialogue')}</h2>
        <p className="native-greeting-dialogue">
          {t('Workflow: {text}', { text: conversation.greeting })}{'\n'}
          {t('Approval reply: {text}', { text: conversation.reply })}
        </p>
      </section>
    );
  }

  const locked = pending || submitted;
  return (
    <section className="ov-card native-greeting-panel" aria-labelledby="native-reply-title">
      <h2 id="native-reply-title">{t('Waiting for human approval')}</h2>
      <p>{t('Workflow: {text}', { text: conversation.greeting })}</p>
      <form className="native-greeting-form" onSubmit={submit}>
        <label className="field">
          {t('Approval reply')}
          <textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={3} required
            maxLength={MAX_REPLY_LENGTH} disabled={locked} aria-describedby="native-reply-help" />
        </label>
        <p id="native-reply-help" className="help">{t('The workflow ends after submission. Your reply is recorded in Temporal history.')}</p>
        {error && <p className="run-error" role="alert">{t(error)}</p>}
        {submitted && <p role="status">{t('Reply submitted. Waiting for the workflow to finish.')}</p>}
        <button type="submit" className="btn btn-primary" disabled={locked || !reply.trim()}>
          {t(pending ? 'Submitting…' : 'Submit reply')}
        </button>
      </form>
    </section>
  );
}