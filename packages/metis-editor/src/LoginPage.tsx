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
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, ApiError, setToken } from './api.js';
import { useI18n } from './i18n.js';
import { LanguageSwitch } from './ui/LanguageSwitch.js';

async function localAdminToken(signal: AbortSignal): Promise<string | undefined> {
  const response = await fetch('/api/auth/local-admin', {
    method: 'POST',
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'x-metis-local-login': '1' },
    signal,
  });
  if (!response.ok) return undefined;
  const data = await response.json() as { token?: unknown };
  return typeof data.token === 'string' && data.token ? data.token : undefined;
}

export function LoginPage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string>();
  const navigate = useNavigate();
  const state = useLocation().state as { signedOut?: boolean; returnTo?: string } | null;
  const signedOut = state?.signedOut === true;
  const returnTo = typeof state?.returnTo === 'string' && /^\/(?![\\/])/.test(state.returnTo) ? state.returnTo : '/';
  const manual = useRef(false);

  useEffect(() => {
    if (signedOut || window.location.hostname !== '127.0.0.1' || window.location.protocol !== 'http:') return;
    const controller = new AbortController();
    localAdminToken(controller.signal).then((token) => {
      if (!token || manual.current || controller.signal.aborted) return;
      setToken(token);
      navigate(returnTo, { replace: true });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [navigate, returnTo, signedOut]);

  return (
    <main className="shell-main login-main" aria-label={t('Sign in')}>
      <form
        className="login-card"
        onSubmit={(event) => {
          event.preventDefault();
          manual.current = true;
          api
            .login(userId, secret)
            .then(() => navigate(returnTo, { replace: true }))
            .catch((cause: unknown) => setError(cause instanceof ApiError ? cause.message : ''));
        }}
      >
        <LanguageSwitch />
        <div className="login-brand">
          <span className="login-wordmark" aria-hidden="true">
            met<span className="wordmark-tail">is</span>
          </span>
          <h1 className="login-title">{t('Welcome back')}</h1>
          <p className="login-tag">{t('The open workflow engine. Sign in to build and run.')}</p>
        </div>
        <div className="field">
          <label htmlFor="userId">{t('User')}</label>
          <input
            id="userId"
            value={userId}
            autoComplete="username"
            onChange={(event) => setUserId(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="secret">{t('Password')}</label>
          <input
            id="secret"
            type="password"
            value={secret}
            autoComplete="current-password"
            onChange={(event) => setSecret(event.target.value)}
          />
        </div>
        {error !== undefined && (
          <p role="alert" className="login-error">
            {error || t('Could not sign in.')}
          </p>
        )}
        <button type="submit" className="btn btn-primary">
          {t('Sign in')}
        </button>
      </form>
    </main>
  );
}
