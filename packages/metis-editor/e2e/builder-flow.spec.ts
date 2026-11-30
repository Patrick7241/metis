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
 * The builder header lifecycle: New workflow starts empty even after another
 * was open, Save draft / Run / Publish each raise a toast and move the status
 * chip, and the builder carries its own light/dark toggle.
 */
import { test, expect, type Page } from '@playwright/test';
import { login, addStep, closeStep, editStep } from './helpers.js';

const seedWorkflow = (page: Page) =>
  page.evaluate(async () => {
    const token = localStorage.getItem('metis-token');
    const res = await fetch('/api/workflows', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Seeded flow',
        nodes: [
          { id: 'a', type: 'webhookconfig', version: 'v1', position: { x: 80, y: 120 }, data: { label: 'Hook', config: {} } },
          { id: 'b', type: 'code', version: 'v1', position: { x: 400, y: 120 }, data: { label: 'Code', config: {} } },
        ],
        edges: [{ id: 'e', source: 'a', target: 'b', sourceHandle: null }],
      }),
    });
    return (await res.json()) as { id: string };
  });

test('New workflow starts from an empty canvas, even after another was open', async ({ page }) => {
  await login(page);
  const { id } = await seedWorkflow(page);

  // Open the seeded workflow: its two nodes are on the canvas.
  await page.goto(`http://127.0.0.1:4180/workflows/${id}/edit`);
  await expect(page.locator('.metis-node')).toHaveCount(2);

  // Back to the list, then New workflow: the canvas must be EMPTY, not the last
  // workflow's graph (the /workflows/new route has no id to load).
  await page.getByRole('link', { name: 'Back to workflows' }).click();
  await page.getByRole('link', { name: 'New workflow' }).click();
  await expect(page).toHaveURL(/\/workflows\/new$/);
  await expect(page.locator('.metis-node')).toHaveCount(0);
  await expect(page.locator('.b-name')).toHaveValue('Untitled workflow');
  await expect(page.locator('.b-status')).toHaveText('Draft');
});

test('Save draft and Publish each raise a toast and move the status chip', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /Webhook Start/);

  // Save draft -> toast, still a draft.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.locator('.toast-success', { hasText: 'Draft saved' })).toBeVisible();
  await expect(page.locator('.b-status')).toHaveText('Draft');

  // Publish -> toast, chip flips to Published.
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('.toast-success', { hasText: 'is live' })).toBeVisible();
  await expect(page.locator('.b-status')).toHaveText('Published');
});

test('create a workflow from scratch: New, add a step, save, it appears in the list', async ({
  page,
}) => {
  await login(page);
  // Start fresh from the workflows list.
  await page.goto('http://127.0.0.1:4180/workflows');
  await page.getByRole('link', { name: 'New workflow' }).click();
  await expect(page.locator('.metis-node')).toHaveCount(0);

  // Name it, add a step, save.
  const name = `Scratch ${Date.now()}`;
  await page.locator('.b-name').fill(name);
  await addStep(page, /Webhook Start/);
  await expect(page.locator('.metis-node')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save draft' }).click();
  // Saving a new workflow assigns a server id and moves to its /edit URL.
  await expect(page).toHaveURL(/\/workflows\/wf_[^/]+\/edit/);

  // It now shows in the workflows list.
  await page.getByRole('link', { name: 'Back to workflows' }).click();
  await expect(page.locator('.wf-card', { hasText: name })).toBeVisible();
});

test('Run executes a single action step without needing a trigger', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /HTTP API/);
  // Run executes the graph once, in place - a lone action node must not be
  // rejected as an invalid definition (that rule is only for Publish), and Run
  // stays on the builder rather than leaving for the runs page.
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.toast-info', { hasText: 'Run started' })).toBeVisible();
  await expect(page).toHaveURL(/\/workflows\/wf_[^/]+\/edit/);
  // The step ran (a run state paints on the node), rather than the run being rejected.
  await expect(page.locator('.metis-node.is-completed, .metis-node.is-failed')).toBeVisible({
    timeout: 15000,
  });
});

test('Publish on a triggerless graph explains it needs a trigger, and stays a draft', async ({
  page,
}) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /HTTP API/);
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('.toast-error', { hasText: /trigger/i })).toBeVisible();
  await expect(page.locator('.b-status')).toHaveText('Draft');
});

test('the builder carries its own theme toggle', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('metis-theme', 'dark'));
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await page.getByRole('button', { name: 'Switch color theme' }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
});

test('a missing workflow does not turn into a new draft', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/wf-deleted-for-test/edit');
  await expect(page.getByRole('alert')).toHaveText('This workflow is no longer available.');
  await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Workflows', exact: true }).click();
  await expect(page).toHaveURL(/\/workflows$/);
});

test('the builder can retry a failed definition load without creating another workflow', async ({ page }) => {
  await login(page);
  const { id } = await seedWorkflow(page);
  await page.route(`**/api/workflows/${id}`, (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto(`http://127.0.0.1:4180/workflows/${id}/edit`);
  await expect(page.getByRole('alert')).toHaveText('Could not open this workflow.');
  await expect(page.getByRole('button', { name: 'Add step' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('textbox', { name: 'Workflow name' })).toHaveValue('Seeded flow');
  await expect(page.locator('.metis-node')).toHaveCount(2);
  await expect(page).toHaveURL(new RegExp(`/workflows/${id}/edit$`));
});

test('the mobile builder keeps its actions in view and removes the first-step hint after use', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  const guide = page.getByRole('heading', { name: 'Start with one step' });
  await expect(guide).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
  await addStep(page, /Webhook Start/);
  await expect(guide).toBeHidden();
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeEnabled();
  for (const action of ['Save draft', 'Run', 'Publish']) {
    await expect(page.getByRole('button', { name: action, exact: true })).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('editing, switching nodes and saving do not move the canvas', async ({ page }) => {
  await login(page);
  const { id } = await seedWorkflow(page);
  await page.goto(`http://127.0.0.1:4180/workflows/${id}/edit`);
  const canvas = page.locator('.builder-canvas');
  const nodes = canvas.locator('.metis-node');
  await expect(nodes).toHaveCount(2);
  await expect(nodes.last()).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const [bounds, first, last] = await Promise.all([canvas.boundingBox(), nodes.first().boundingBox(), nodes.last().boundingBox()]);
    return bounds && first && last ? Math.abs((first.x + last.x + last.width) / 2 - (bounds.x + bounds.width / 2)) : Infinity;
  }).toBeLessThan(4);
  const viewport = canvas.locator('.react-flow__viewport');
  const position = () => viewport.evaluate((el) => ({
    top: el.closest('.builder-canvas')?.getBoundingClientRect().top,
    transform: (el as HTMLElement).style.transform,
  }));
  const original = await position();
  await nodes.first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(nodes.first()).toHaveClass(/selected/);
  await nodes.first().getByRole('button', { name: 'Edit step' }).click();
  await expect(page.getByRole('textbox', { name: 'Step name' })).toHaveValue('Hook');
  await editStep(page, nodes.last());
  await expect(page.getByRole('textbox', { name: 'Data in' })).toBeVisible();
  // An editor control can hold focus while a canvas node is still selected.
  await page.getByRole('tab', { name: 'Parameters' }).press('Delete');
  await expect(nodes).toHaveCount(2);
  await closeStep(page);
  await page.getByRole('textbox', { name: 'Workflow name' }).fill('Stable while editing');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  expect(await position()).toEqual(original);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.locator('.saved-hint')).toBeVisible();
  expect(await position()).toEqual(original);
  await editStep(page, nodes.last());
  await expect(page.getByRole('textbox', { name: 'Data in' })).toBeVisible();
});

test('a declared signal field can be mapped, sent and inspected from the builder', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /^Signal/);
  const signal = page.locator('.metis-node[data-node-type="signal"]');
  const inspector = await editStep(page, signal);
  await inspector.locator('[data-field="signalType"] input').fill('say-hello');
  await inspector.getByLabel('Example signal (JSON)').fill('{"text":"你好"}');
  await inspector.getByRole('button', { name: 'Use these fields' }).click();
  await closeStep(page);

  await signal.getByRole('button', { name: 'Add a step after this one' }).click();
  const library = page.locator('.library');
  await library.getByLabel('Find a step').fill('Code');
  await library.getByRole('button', { name: /^Code\b/ }).first().click();
  const code = page.locator('.metis-node[data-node-type="code"]');
  await code.dblclick();
  const details = page.getByRole('dialog', { name: 'Code' });
  const mapped = details.getByRole('textbox', { name: 'Data in' });
  await details.getByRole('button', { name: /insert .* text$/i }).dragTo(mapped);
  await expect(mapped).toHaveValue(/^\{\{node-[\da-f-]+\.data\.text\}\}$/);
  await details.getByRole('button', { name: 'Back to canvas' }).click();

  let definition: { nodes: { id: string; type: string }[] };
  const executionId = 'exec_inline_signal_test';
  let submitted = false;
  await page.route('**/api/executions', async (route) => {
    definition = route.request().postDataJSON().definition;
    await route.fulfill({ status: 202, json: { executionId } });
  });
  await page.route(`**/api/executions/${executionId}`, (route) => {
    const signalId = definition.nodes.find((node) => node.type === 'signal')!.id;
    const codeId = definition.nodes.find((node) => node.type === 'code')!.id;
    return route.fulfill({ json: { meta: { executionId, status: submitted ? 'completed' : 'running' }, logs: submitted
      ? [{ nodeId: signalId, nodeType: 'signal', event: 'workflow.node.completed', output: { text: '你好', metadata: { language: 'zh' } }, sequence: 12 },
        { nodeId: codeId, nodeType: 'code', event: 'workflow.node.completed', outcome: 'completed', output: { message: '你好hello!' }, sequence: 22 }]
      : [{ nodeId: signalId, nodeType: 'signal', event: 'workflow.node.waiting', signalType: 'say-hello', sequence: 10 }] } });
  });
  await page.route(`**/api/executions/${executionId}/signal`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({ signalType: 'say-hello', signalParams: { text: '你好' } });
    submitted = true;
    await route.fulfill({ status: 202, json: { ok: true } });
  });
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page).toHaveURL(/\/workflows\/wf_[^/]+\/edit$/);
  const run = page.getByRole('region', { name: 'Run data' });
  await run.getByRole('textbox', { name: 'Text to send' }).fill('你好');
  await run.getByRole('button', { name: 'Run data' }).click();
  await expect(run.getByRole('textbox', { name: 'Text to send' })).toBeHidden();
  await run.getByRole('button', { name: 'Run data' }).click();
  await expect(run.getByRole('textbox', { name: 'Text to send' })).toHaveValue('你好');
  await run.getByRole('button', { name: 'Send signal' }).click();
  await expect(run).toContainText('你好hello!');
  await run.getByRole('button', { name: 'Edit step' }).click();
  await expect(page).toHaveURL(/\/workflows\/wf_[^/]+\/edit$/);
  await expect(mapped).toHaveValue(/^\{\{node-[\da-f-]+\.data\.text\}\}$/);
  const nodeOutput = details.getByRole('region', { name: 'Node output' });
  await expect(nodeOutput).toContainText('你好hello!');
  await expect(details.getByRole('textbox', { name: 'Sample input JSON' })).toHaveValue('"你好"');
  const discovered = details.getByRole('button', { name: /insert .* metadata\.language$/i });
  await expect(discovered).toContainText('"zh"');
  await mapped.fill('');
  await discovered.click();
  await expect(mapped).toHaveValue(/^\{\{node-[\da-f-]+\.data\.metadata\.language\}\}$/);
  await expect(details.getByRole('textbox', { name: 'Sample input JSON' })).toHaveValue('"zh"');
});

test('a parked run accepts typed signal fields and previews a row result as a table', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /^Signal/);
  const config = await editStep(page);
  await config.locator('[data-field="signalType"] input').fill('review');
  await config.getByLabel('Example signal (JSON)').fill('{"count": 2, "approved": false}');
  await config.getByRole('button', { name: 'Use these fields' }).click();
  await closeStep(page);

  const executionId = 'exec_typed_signal';
  let signalId: string;
  let submitted = false;
  await page.route('**/api/executions', (route) => {
    signalId = route.request().postDataJSON().definition.nodes[0].id;
    return route.fulfill({ status: 202, json: { executionId } });
  });
  await page.route(`**/api/executions/${executionId}`, (route) => route.fulfill({ json: {
    meta: { executionId, status: submitted ? 'completed' : 'running' },
    logs: submitted ? [{ nodeId: signalId, nodeType: 'signal', outcome: 'completed', output: [{ count: 0, approved: true }] }]
      : [{ nodeId: signalId, nodeType: 'signal', event: 'workflow.node.waiting', signalType: 'review', sequence: 1 }],
  } }));
  await page.route(`**/api/executions/${executionId}/signal`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ signalType: 'review', signalParams: { count: 0, approved: true } });
    submitted = true;
    return route.fulfill({ status: 202, json: { ok: true } });
  });

  await page.getByRole('button', { name: 'Run', exact: true }).press('Control+Enter');
  const run = page.getByRole('region', { name: 'Run data' });
  await run.getByRole('button', { name: 'Send signal' }).click();
  await expect(run.getByRole('spinbutton', { name: 'count' })).toHaveAttribute('aria-invalid', 'true');
  await run.getByRole('spinbutton', { name: 'count' }).fill('0');
  await run.getByRole('combobox', { name: 'approved' }).selectOption('true');
  await run.getByRole('button', { name: 'Edit JSON' }).click();
  await expect(run.getByLabel('Signal payload (JSON)')).toHaveValue(JSON.stringify({ count: 0, approved: true }, null, 2));
  await run.getByRole('button', { name: 'Use fields' }).click();
  await run.getByRole('button', { name: 'Send signal' }).click();
  await run.getByRole('button', { name: 'Table', exact: true }).click();
  const table = run.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText(['count', 'approved']);
  await expect(table.getByRole('cell')).toHaveText(['0', 'true']);
  await run.getByRole('button', { name: 'JSON', exact: true }).click();
  await expect(run.locator('.test-output')).toContainText('"approved": true');
});
