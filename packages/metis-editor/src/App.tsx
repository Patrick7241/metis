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

/**
 * The editor shell: top bar, routing and the identity
 * tokens live. The builder canvas, inspector, palette and run viewer
 * mount into this frame in the following iterations.
 */
import { lazy, Suspense, useEffect, useState, type ReactElement } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { getToken, api } from './api.js';
import { LoginPage } from './LoginPage.js';
import { Overview } from './Overview.js';
import { WorkflowsPage } from './WorkflowsPage.js';
import { RunsPage } from './runs/RunsPage.js';
import { ExecutionPage } from './runs/ExecutionPage.js';

import { OperatePage } from './runs/OperatePage.js';
import { ReviewQueuePage } from './runs/ReviewQueuePage.js';
import { ConnectorsPage } from './ConnectorsPage.js';
import { AccountPage } from './AccountPage.js';
import { AuditPage } from './AuditPage.js';
import { Shell } from './Shell.js';
import { Toasts } from './ui/Toasts.js';
import { useI18n } from './i18n.js';

// The desktop editor and native graph do not belong on the login/overview
// critical path. Load them when the user actually opens a canvas.
const BuilderPage = lazy(() => import('./builder/BuilderPage.js').then((module) => ({ default: module.BuilderPage })));
const NativeRunPage = lazy(() => import('./runs/NativeRunPage.js').then((module) => ({ default: module.NativeRunPage })));

function PageLoading() {
  const { t } = useI18n();
  return <main className="shell-main" role="status">{t('Loading…')}</main>;
}

/** Send an unauthenticated visit to /login instead of rendering a 401-ing shell. */
function RequireAuth({ children }: { children: ReactElement }) {
  const { pathname, search, hash } = useLocation();
  const [checking, setChecking] = useState(() => !!getToken());
  useEffect(() => {
    if (!checking) return;
    let active = true;
    // Tokens from before a local restart can still be in browser storage.
    // The API client clears a rejected token before the login redirect.
    api.me().catch(() => undefined).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [checking]);
  if (checking) return null;
  return getToken() ? children : <Navigate to="/login" replace state={{ returnTo: pathname + search + hash }} />;
}

/** An authed app view: the sidebar shell wraps the page. */
function AppView({ children }: { children: ReactElement }) {
  return (
    <RequireAuth>
      <Shell>{children}</Shell>
    </RequireAuth>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Toasts />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {/* Full-screen surfaces: the builder owns the whole viewport. */}
        <Route path="/workflows/new" element={<RequireAuth><Suspense fallback={<PageLoading />}><BuilderPage /></Suspense></RequireAuth>} />
        <Route path="/workflows/:workflowId/edit" element={<RequireAuth><Suspense fallback={<PageLoading />}><BuilderPage /></Suspense></RequireAuth>} />
        {/* Sidebar app views. */}
        <Route path="/" element={<AppView><Overview /></AppView>} />
        <Route path="/workflows" element={<AppView><WorkflowsPage /></AppView>} />
        <Route path="/workflows/:workflowId/runs" element={<AppView><RunsPage /></AppView>} />
        <Route path="/executions/:executionId" element={<AppView><ExecutionPage /></AppView>} />
        {/* History merged into Operate; old links keep working. */}
        <Route path="/history" element={<Navigate to="/operate" replace />} />
        <Route path="/operate" element={<AppView><OperatePage /></AppView>} />
        <Route path="/operate/temporal/:workflowId/:runId" element={<AppView><Suspense fallback={<PageLoading />}><NativeRunPage /></Suspense></AppView>} />
        <Route path="/reviews" element={<AppView><ReviewQueuePage /></AppView>} />
        <Route path="/connectors" element={<AppView><ConnectorsPage /></AppView>} />
        <Route path="/activity" element={<AppView><AuditPage /></AppView>} />
        <Route path="/account" element={<AppView><AccountPage /></AppView>} />
      </Routes>
    </BrowserRouter>
  );
}
