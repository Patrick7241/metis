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
 * B3: the workflows list. Each workflow is a card - a mini node-chain preview,
 * name + status, step count - that opens the builder, with Runs and Delete
 * actions alongside.
 */
import { test, expect, type Page } from '@playwright/test';
import { login } from './helpers.js';

const seed = (page: Page, name: string) =>
  page.evaluate(async (workflowName) => {
    const token = localStorage.getItem('metis-token');
    const res = await fetch('/api/workflows', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: workflowName,
        nodes: [
          { id: 'a', type: 'webhookconfig', version: 'v1', data: { label: 'Webhook', config: {} } },
          { id: 'b', type: 'code', version: 'v1', data: { label: 'Code', config: {} } },
          { id: 'c', type: 'api', version: 'v1', data: { label: 'API', config: {} } },
        ],
        edges: [
          { id: 'e1', source: 'a', target: 'b', sourceHandle: null },
          { id: 'e2', source: 'b', target: 'c', sourceHandle: null },
        ],
      }),
    });
    return (await res.json()) as { id: string };
  }, name);

test('a workflow renders as a card with its chain, status and step count', async ({ page }) => {
  await login(page);
  const name = `List card ${Date.now()}`;
  await seed(page, name);
  await page.goto('http://127.0.0.1:4180/workflows');

  const card = page.locator('.wf-card', { hasText: name });
  await expect(card).toBeVisible();
  await expect(card.locator('.wf-meta')).toContainText('3 steps');
  // Three steps -> three category-tinted chain chips.
  await expect(card.locator('.chain-chip')).toHaveCount(3);
  await expect(card.locator('.status')).toHaveText('Draft');
});

test('the card opens the builder and offers Runs + Delete', async ({ page }) => {
  await login(page);
  const name = `List actions ${Date.now()}`;
  await seed(page, name);
  await page.goto('http://127.0.0.1:4180/workflows');
  const card = page.locator('.wf-card', { hasText: name });

  await expect(card.getByRole('link', { name: 'Runs' })).toBeVisible();
  // Deleting asks for confirmation (the modal's own confirm button), then the
  // card leaves the list.
  await card.getByRole('button', { name: 'Delete' }).click();
  await page.locator('.btn-danger').getByText('Delete', { exact: true }).click();
  await expect(page.locator('.wf-card', { hasText: name })).toHaveCount(0);
});

test('the library separates retrieval errors from empty data and filters across loaded pages', async ({ page }) => {
  const def = (id: string, name: string, status: string, description?: string) => ({
    id, name, status, description, type: 'workflow', nodes: [], edges: [], version: 1, changeset: 0,
  });
  let available = false;
  await page.route('**/api/workflows?limit=*', (route) => {
    if (!available) return route.fulfill({ status: 503, json: {} });
    const cursor = new URL(route.request().url()).searchParams.has('cursor');
    return route.fulfill({ json: cursor
      ? { items: [def('published', 'Order processing', 'published', 'Warehouse sync')] }
      : { items: [def('draft', 'Draft order flow', 'draft')], cursor: 'older' },
    });
  });
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows');
  const library = page.getByRole('region', { name: 'Saved definitions' });
  await expect(library.getByRole('alert')).toContainText('Could not load saved workflows');
  await expect(library.getByText('No saved Metis definitions')).toHaveCount(0);
  available = true;
  await library.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Draft order flow')).toBeVisible();
  await page.getByRole('button', { name: 'Published' }).click();
  await expect(page.getByText('No saved workflows match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByText('Order processing')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search saved workflows' }).fill('WAREHOUSE');
  await expect(page.getByText('Order processing')).toBeVisible();
  await expect(page.getByText('Draft order flow')).toHaveCount(0);
  await library.getByRole('searchbox').fill('does not match');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText('Draft order flow')).toBeVisible();
  await expect(page.getByText('Order processing')).toBeVisible();
});

test('Workflows lists connected Temporal runs even with no definitions and restores search and page after detail', async ({ page }) => {
  const workflowId = 'external-workflow';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const olderRunId = 'acefd1dd-94cc-45d5-a8f9-abfaacfe6508';
  await page.route('**/api/workflows?limit=*', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/operate/summary', (route) => route.fulfill({ json: { namespace: 'connected-test' } }));
  await page.route('**/api/executions/temporal?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const older = params.has('cursor');
    const native = { workflowId, runId: older ? olderRunId : runId, status: 'completed', type: 'External', nativeTraceAvailable: true };
    const metis = { workflowId: 'exec-managed', runId: 'managed-run', status: 'completed', type: 'Metis', metisWorkflowId: 'wf_managed' };
    return route.fulfill({ json: { items: params.get('value') ? [native] : [native, metis], cursor: older ? undefined : 'older' } });
  });
  await page.route(`**/api/executions/temporal/${workflowId}/${olderRunId}/trace`, (route) => route.fulfill({ json: {
    namespace: 'connected-test', workflowId, runId: olderRunId, workflowType: 'External', status: 'COMPLETED', steps: [], truncated: false,
  } }));
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows');
  const board = page.getByRole('region', { name: 'Runs board' });
  await expect(board.getByTitle('Connected namespace')).toHaveText('connected-test');
  await expect(board.getByRole('link', { name: workflowId })).toBeVisible();
  await expect(board.getByRole('link', { name: 'exec-managed' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No saved Metis definitions' })).toBeVisible();

  await board.getByRole('searchbox').fill(workflowId);
  const searched = page.waitForRequest((request) => new URL(request.url()).searchParams.get('value') === workflowId);
  await board.getByRole('button', { name: 'Search', exact: true }).click();
  expect(new URL((await searched).url()).searchParams.get('field')).toBe('workflowId');
  await expect(board.getByRole('link', { name: 'exec-managed' })).toHaveCount(0);
  await board.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(board.getByText('Page 2')).toBeVisible();
  const listUrl = page.url();
  await board.getByRole('link', { name: workflowId }).click();
  await expect(page).toHaveURL(new RegExp(`/operate/temporal/${workflowId}/${olderRunId}$`));
  await page.getByRole('link', { name: 'Back to workflows' }).click();
  await expect(page).toHaveURL(listUrl);
  await expect(board.getByText('Page 2')).toBeVisible();
  await expect(board.getByRole('searchbox')).toHaveValue(workflowId);
  await board.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(board.getByRole('button', { name: `Copy runId ${runId}` })).toBeVisible();
});

test('Workflows retries a run load error on mobile and only offers actions allowed for that run', async ({ page }) => {
  const workflowId = 'external-approval';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const olderRunId = 'acefd1dd-94cc-45d5-a8f9-abfaacfe6508';
  let available = false;
  let canceled = false;
  await page.setViewportSize({ width: 375, height: 820 });
  await page.route('**/api/executions/temporal?*', (route) => {
    if (!available) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { items: [
      { workflowId, runId, status: canceled ? 'canceled' : 'running', type: 'External', nativeActionsAvailable: !canceled },
      { workflowId, runId: olderRunId, status: 'running', type: 'External', nativeActionsAvailable: false },
    ] } });
  });
  const cancelPath = `/api/executions/temporal/${workflowId}/${runId}/cancel`;
  await page.route(`**${cancelPath}`, (route) => {
    canceled = true;
    return route.fulfill({ status: 202, json: { workflowId, runId, status: 'accepted' } });
  });
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows');
  const board = page.getByRole('region', { name: 'Runs board' });
  await expect(board.getByRole('alert')).toContainText('Could not reach Temporal.');
  await expect(board.getByText('No runs yet')).toHaveCount(0);
  available = true;
  await board.getByRole('button', { name: 'Retry' }).click();
  const row = (id: string) => board.getByRole('row').filter({ has: page.getByRole('button', { name: `Copy runId ${id}` }) });
  const cancel = row(runId).getByRole('button', { name: 'Cancel', exact: true });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(row(olderRunId).getByRole('button', { name: /^(Cancel|Terminate|Reset)$/ })).toHaveCount(0);
  const confirm = page.waitForEvent('dialog').then(async (dialog) => {
    expect(dialog.message()).toContain(runId);
    await dialog.accept();
  });
  const request = page.waitForRequest((request) => new URL(request.url()).pathname === cancelPath);
  await cancel.click();
  await confirm;
  expect((await request).method()).toBe('POST');
  await expect(board.getByRole('status')).toContainText('Cancellation requested');
  await expect(cancel).toHaveCount(0);
});
