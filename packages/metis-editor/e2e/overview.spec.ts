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

import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('Overview uses Temporal even when Metis has saved no workflows or runs', async ({ page }) => {
  const workflowId = 'external/model approval';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  await page.route('**/api/workflows?limit=*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/executions?limit=*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/operate/summary', (route) => route.fulfill({ json: {
    namespace: 'test-ns', counts: { running: 1, failed: 4, continuedasnew: 2 },
  } }));
  await page.route('**/api/executions/temporal?limit=10', (route) => route.fulfill({ json: { items: [{
    workflowId, runId, type: 'ModelLifecycle', status: 'running', nativeTraceAvailable: true,
  }] } }));
  await page.route(`**/${runId}/trace`, (route) => route.fulfill({ json: {
    workflowId, runId, workflowType: 'ModelLifecycle', status: 'RUNNING',
    steps: [{ id: '1', label: 'Started', state: 'completed' }], truncated: false,
  } }));
  await login(page);
  const main = page.getByRole('main', { name: 'Overview' });
  await expect(main.getByRole('heading', { name: 'Temporal Overview' })).toBeVisible();
  await expect(main).toContainText('test-ns');
  const counts = main.getByRole('region', { name: 'Temporal run counts' });
  await expect(counts.locator('.ov-stat', { hasText: 'Total runs' }).locator('.ov-stat-val')).toHaveText('7');
  await counts.getByText('All statuses', { exact: true }).click();
  await expect(counts.getByRole('link', { name: 'Continued as new 2' })).toHaveAttribute('href', '/operate?status=ContinuedAsNew');
  const run = main.getByRole('link', { name: workflowId, exact: true });
  await expect(main.getByRole('link', { name: 'View all runs' })).toHaveAttribute('href', '/operate');
  await expect(run).toHaveAttribute('href', `/operate/temporal/${encodeURIComponent(workflowId)}/${runId}`);
  await run.click();
  await expect(page.getByRole('heading', { name: workflowId })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Read-only run canvas' }).getByRole('button', { name: /Started/ })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Overview' }).click();
  await expect(page.getByRole('heading', { name: 'Temporal Overview' })).toBeVisible();
});

test('Overview reports failures separately and allows recovery to a true empty state', async ({ page }) => {
  let countsDown = true;
  let listDown = false;
  const items = [{ workflowId: 'visible-run', runId: 'run-a', status: 'running', type: 'Test' }];
  await page.route('**/api/operate/summary', (route) => route.fulfill(countsDown
    ? { status: 503, json: {} }
    : { json: { namespace: 'test-ns', counts: {} } }));
  await page.route('**/api/executions/temporal?limit=10', (route) => route.fulfill(listDown
    ? { status: 503, json: {} }
    : { json: { items } }));
  await login(page);
  const main = page.getByRole('main', { name: 'Overview' });
  await expect(main.getByRole('alert')).toHaveText('Could not load Temporal counts.');
  await expect(main.getByText('visible-run')).toBeVisible();
  await expect(main.getByRole('link', { name: 'visible-run' })).toHaveCount(0);

  countsDown = false;
  listDown = true;
  await main.getByRole('button', { name: 'Refresh' }).click();
  await expect(main.getByRole('alert')).toHaveText('Could not load recent Temporal runs.');
  await expect(main.getByText(/No runs found/)).toHaveCount(0);

  listDown = false;
  items.length = 0;
  await main.getByRole('button', { name: 'Refresh' }).click();
  await expect(main.getByText(/No runs found/)).toBeVisible();
  await expect(main.getByRole('alert')).toHaveCount(0);
  await main.getByRole('link', { name: 'View all runs' }).click();
  await expect(page).toHaveURL(/\/operate$/);
});
