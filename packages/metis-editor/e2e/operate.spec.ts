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
 * Operate - the ONE runs surface (History merged in): the hero + pill + duration
 * identity, counts + worker health, server-side filters, run actions, schedules,
 * the /history redirect and the origin-aware back-link from the run detail.
 */
import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('operate is the one runs surface: hero, pills, durations, counts, actions', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');

  // The merged identity: hero band + the former History's definition copy.
  await expect(page.locator('.page-hero .page-title')).toHaveText('Operate');
  await expect(page.locator('.page-hero-sub')).toContainText('Inspect native and Metis runs');
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();

  // Headline counts + worker health from /api/operate/summary.
  await expect(page.locator('.op-count.op-completed .op-count-value')).toHaveText('7');
  await expect(page.getByTestId('worker-health')).toContainText('workers polling');
  await expect(page.getByTestId('worker-health')).toContainText('metis-workflow-tasks');

  // Runs render with the tinted status pill and a computed duration.
  const board = page.locator('section[aria-label="Runs board"]');
  const completedRow = board.locator('tbody tr', { hasText: 'exec_seeded_1' });
  await expect(completedRow.locator('.status')).toHaveText('completed');
  await expect(completedRow).toContainText('2.0s');
  await expect(
    board.locator('tbody tr', { hasText: 'exec_seeded_failed' }).locator('.status'),
  ).toHaveText('failed');

  // Row identity: the METIS workflow name leads; executionId + runId beneath.
  await expect(completedRow.getByRole('link')).toHaveText('Order approvals');
  await expect(completedRow).toContainText('exec_seeded_1');
  await expect(completedRow).toContainText('run run-seed');
  await expect(completedRow.getByRole('button', { name: /Copy runId/ })).toBeVisible();

  // Upcoming: the executions that are GOING to run, from schedule fire times.
  const upcomingSection = page.locator('section[aria-label="Upcoming runs"]');
  await expect(upcomingSection).toContainText('Daily digest');
  await expect(upcomingSection.locator('.upcoming-item')).toHaveCount(2);

  // The board lists the seeded runs; filtering asks the SERVER for Running only.
  await expect(board.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('tab', { name: 'Running' }).click();
  await expect(board.locator('tbody tr')).toHaveCount(1);
  const runningRow = board.locator('tbody tr').first();
  await expect(runningRow).toContainText('exec_seeded_running');

  // The running run is PARKED on a signal: the amber waiting pill + reason.
  await expect(runningRow.locator('.status')).toHaveText('waiting');
  await expect(runningRow).toContainText('waiting for signal: approval');
  await page.getByRole('tab', { name: 'Waiting' }).click();
  await expect(board.locator('tbody tr', { hasText: 'exec_seeded_running' })).toBeVisible();
  await page.getByRole('tab', { name: 'Running' }).click();

  // A running run offers the operator levers; terminate + reset round-trip.
  await expect(runningRow.getByRole('button', { name: 'Cancel' })).toBeVisible();
  const terminated = page.waitForResponse((response) =>
    response.url().includes('/terminate') && response.status() === 202,
  );
  await runningRow.getByRole('button', { name: 'Terminate' }).click();
  const stopConfirm = page.getByRole('dialog', { name: /^Terminate / });
  await expect(stopConfirm.getByRole('button', { name: 'Keep run' })).toBeFocused();
  await stopConfirm.getByRole('button', { name: 'Terminate' }).click();
  expect((await terminated).request().postDataJSON()).toEqual({ runId: 'run-seeded-0' });

  const reset = page.waitForResponse((response) =>
    response.url().includes('/reset') && response.status() === 202,
  );
  await board.locator('tbody tr').first().getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('dialog', { name: /^Reset / }).getByRole('button', { name: 'Reset' }).click();
  expect((await reset).request().postDataJSON()).toEqual({ runId: 'run-seeded-0' });
});

test('operate: schedules panel lists Temporal Schedules and pause round-trips', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');

  const schedulesSection = page.locator('section[aria-label="Schedules"]');
  await expect(schedulesSection).toBeVisible();
  const row = schedulesSection.locator('tbody tr').first();
  await expect(row).toContainText('Daily digest');
  await expect(row).toContainText('0 9 * * *');
  await expect(row).toContainText('active');

  const paused = page.waitForResponse(
    (response) => response.url().includes('/schedules/wf-daily/pause') && response.status() === 202,
  );
  await row.getByRole('button', { name: 'Pause' }).click();
  await paused;
});

test('run explorer combines exact search and status, pages, and returns to the selected page', async ({ page }) => {
  const first = { workflowId: 'run #1 / 审批', runId: 'run-first', type: 'External', status: 'running' };
  const older = { ...first, runId: 'run-older', nativeTraceAvailable: true };
  const calls: URLSearchParams[] = [];
  await page.route((url) => url.pathname === '/api/executions/temporal', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    calls.push(params);
    const items = params.get('cursor') ? [older] : [first];
    await route.fulfill({ json: { items, cursor: params.get('cursor') ? undefined : 'second-page' } });
  });
  await page.route('**/run-older/trace', (route) => route.fulfill({ json: {
    ...older, status: 'RUNNING', workflowType: older.type, namespace: 'test', steps: [], truncated: false,
    info: { taskQueue: 'native-review', historyLength: 12, pendingActivityCount: 1,
      pendingActivities: [{ id: 'stage-2', type: 'Scan', state: 'started', attempt: 2, maximumAttempts: 5 }] },
  } }));
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate?status=Running');
  const explorer = page.getByRole('region', { name: 'Runs board' });
  await expect(explorer.getByRole('tab', { name: 'Running' })).toHaveAttribute('aria-selected', 'true');
  await explorer.getByRole('searchbox', { name: 'Exact match' }).fill(first.workflowId);
  await explorer.getByRole('button', { name: 'Search', exact: true }).click();
  await expect.poll(() => calls.at(-1)?.get('value')).toBe(first.workflowId);
  expect(calls.at(-1)?.get('status')).toBe('Running');
  expect(calls.at(-1)?.get('field')).toBe('workflowId');
  await explorer.getByRole('button', { name: 'Next' }).click();
  await expect(explorer.getByText('Page 2')).toBeVisible();
  await explorer.getByRole('link', { name: first.workflowId }).click();
  await expect(page.getByRole('link', { name: 'View exact run in Temporal Web UI' })).toHaveAttribute('href',
    'http://127.0.0.1:8233/namespaces/test/workflows/run%20%231%20%2F%20%E5%AE%A1%E6%89%B9/run-older/history');
  const facts = page.getByRole('region', { name: 'Run details' });
  await expect(facts).toContainText('native-review');
  await facts.getByText('Pending activities').click();
  await expect(facts.getByText('attempt 2 of 5')).toBeVisible();
  await page.getByRole('link', { name: 'Back to Operate' }).click();
  await expect(explorer.getByText('Page 2')).toBeVisible();
  await explorer.getByRole('button', { name: 'Previous' }).click();
  await expect(explorer.getByText('Page 1')).toBeVisible();
  await expect(explorer.getByRole('searchbox')).toHaveValue(first.workflowId);
  await explorer.getByRole('button', { name: 'Clear search' }).click();
  await expect.poll(() => calls.at(-1)?.get('value')).toBeNull();
});

test('run explorer does not let a late response replace the new filter', async ({ page }) => {
  let release: () => void;
  const delay = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => url.pathname === '/api/executions/temporal', async (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    if (status === 'Running') await delay;
    await route.fulfill({ json: { items: status ? [{ workflowId: `${status}-result`, runId: 'run', type: 'Example', status: status.toLowerCase() }] : [] } });
  });
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');
  await page.getByRole('tab', { name: 'Running' }).click();
  const runningRequest = page.waitForResponse((response) => response.url().includes('status=Running'));
  await page.getByRole('tab', { name: 'Failed' }).click();
  await expect(page.getByText('Failed-result')).toBeVisible();
  release!();
  await runningRequest;
  await expect(page.getByText('Failed-result')).toBeVisible();
  await expect(page.getByText('Running-result')).toHaveCount(0);
});

test('run detail: family, retries, waiting signal form round-trips', async ({ page }) => {
  await login(page);

  // The completed parent lists its loop children; children link back.
  await page.goto('http://127.0.0.1:4180/executions/exec_seeded_1');
  const family = page.locator('section[aria-label="Related runs"]');
  await expect(family).toContainText('exec_seeded_1-loop-node-0');
  await expect(family).toContainText('exec_seeded_1-loop-node-1');
  await family.getByRole('link', { name: 'exec_seeded_1-loop-node-0' }).click();
  await expect(page).toHaveURL(/exec_seeded_1-loop-node-0$/);

  // The parked run explains itself and prefills the signal it waits for.
  await page.goto('http://127.0.0.1:4180/executions/exec_seeded_running');
  await expect(page.locator('.exec-waiting')).toContainText('waiting for signal: approval');
  await expect(page.getByLabel('Signal name')).toHaveValue('approval');
  await expect(page.locator('section[aria-label="Pending retries"]')).toContainText('attempt 4 of 10');
  const signalled = page.waitForResponse(
    (response) => response.url().includes('/signal') && response.status() === 202,
  );
  await page.getByRole('button', { name: 'Send signal' }).click();
  await signalled;

  // Download exists (the archive escape hatch).
  await expect(page.getByRole('button', { name: 'Download JSON' })).toBeVisible();
});

test('operate: backlog on the worker tile and saved views', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');

  await expect(page.getByTestId('worker-health')).toContainText('3 queued, oldest 12s');

  // Save the Failed filter as a named view; the chip re-applies it.
  page.on('dialog', (dialog) => {
    dialog.accept('My failures').catch(() => undefined);
  });
  await page.getByRole('tab', { name: 'Failed' }).click();
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page.locator('.view-chip')).toContainText('My failures');
  await page.getByRole('tab', { name: 'All' }).click();
  await page.locator('.view-chip-apply', { hasText: 'My failures' }).click();
  await expect(page.getByRole('tab', { name: 'Failed' })).toHaveAttribute('aria-selected', 'true');
});

test('the archive lists runs Temporal forgot, still fully inspectable', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');

  const archive = page.locator('section[aria-label="Archive"]');
  await expect(archive).toContainText('Metis archive');
  // Deliberately NOT "for 90 days": nothing prunes, so the copy must not
  // promise a window. retentionDays is stamped as a TTL for a store that
  // expires rows itself, and neither SQLite nor Postgres does.
  await expect(archive).toContainText('This is not Temporal Archive');
  await expect(archive).not.toContainText('90 days');
  await archive.getByRole('button', { name: 'Check archive' }).click();
  const row = archive.locator('tbody tr', { hasText: 'exec_seeded_ancient' });
  await expect(row.locator('.status')).toHaveText('completed');
  // The board itself does NOT list it (Temporal's view), only the archive.
  await expect(
    page.locator('section[aria-label="Runs board"] tbody tr', { hasText: 'exec_seeded_ancient' }),
  ).toHaveCount(0);

  // Still fully inspectable: the store-backed detail opens with its steps.
  await row.getByRole('link').click();
  await expect(page).toHaveURL(/exec_seeded_ancient$/);
  await expect(page.locator('.timeline .step')).toHaveCount(1);
});

test('/history redirects to operate; the run detail returns to Operate', async ({ page }) => {
  await login(page);

  // Old links keep working: History merged into Operate.
  await page.goto('http://127.0.0.1:4180/history');
  await expect(page).toHaveURL(/\/operate$/);
  await expect(page.locator('.page-hero .page-title')).toHaveText('Operate');

  // Drill into a run; the back-link is origin-aware, not "Back to history".
  await page
    .locator('section[aria-label="Runs board"] tbody tr', { hasText: 'exec_seeded_1' })
    .getByRole('link')
    .click();
  await expect(page).toHaveURL(/\/executions\/exec_seeded_1$/);
  const back = page.getByRole('link', { name: 'Back to Operate' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/operate$/);
});

test('an exact native run opens a read-only canvas and refreshes as it changes', async ({ page }) => {
  const workflowId = 'native-model-approval';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  let completed = false;
  await page.route('**/api/executions/temporal', (route) => route.fulfill({ json: { items: [{
    workflowId, runId, type: 'ModelLifecycle', status: 'running', nativeTraceAvailable: true,
  }] } }));
  await page.route(`**/api/executions/temporal/${workflowId}/${runId}/trace`, (route) => route.fulfill({ json: {
    workflowId, runId, workflowType: 'ModelLifecycle', status: completed ? 'COMPLETED' : 'RUNNING',
    steps: [
      { id: '1', label: 'Started', state: 'completed' },
      { id: '5', label: 'check_model', state: 'completed', kind: 'activity', attempt: 1, events: [
        { id: '5', phase: 'scheduled', at: '2026-07-01T00:00:00.000Z' },
        { id: '6', phase: 'started', at: '2026-07-01T00:00:03.000Z' },
        { id: '7', phase: 'completed', at: '2026-07-01T00:00:05.000Z' },
      ] },
      completed
        ? { id: '8', label: 'Workflow completed', state: 'completed' }
        : { id: 'business-approval', label: 'Waiting for approval', state: 'waiting', kind: 'business' },
    ],
    truncated: false,
  } }));
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');
  await page.getByRole('link', { name: workflowId }).click();
  await expect(page).toHaveURL(new RegExp(`/operate/temporal/${workflowId}/${runId}$`));
  const canvas = page.getByRole('region', { name: 'Read-only run canvas' });
  await expect(canvas.getByRole('button', { name: /Waiting for approval/ })).toBeVisible();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(2);
  const flow = canvas.locator('.react-flow');
  await expect(flow).toHaveClass(/\blight\b/);
  await page.getByRole('button', { name: 'Switch theme' }).click();
  await expect(flow).toHaveClass(/\bdark\b/);
  const zoom = canvas.getByRole('button', { name: 'Zoom In' });
  const contrast = await zoom.evaluate((button) => {
    const luminance = (color: string) => {
      const channels = (color.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const background = luminance(getComputedStyle(button).backgroundColor);
    const foreground = luminance(getComputedStyle(button.querySelector('svg')!).fill);
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await page.getByRole('button', { name: 'Switch theme' }).click();
  await expect(flow).toHaveClass(/\blight\b/);
  const details = canvas.getByRole('region', { name: 'Step details' });
  await expect(details).toContainText('no Temporal history timestamp');
  const modelCheck = canvas.getByRole('button', { name: /check_model/ });
  await modelCheck.focus();
  await modelCheck.press('Enter');
  await expect(modelCheck).toHaveAttribute('aria-pressed', 'true');
  await expect(details.getByRole('heading', { name: 'check_model' })).toBeVisible();
  await expect(details.locator('time')).toHaveCount(3);
  await expect(details.locator('time').last()).toHaveAttribute('datetime', '2026-07-01T00:00:05.000Z');
  await expect(page.getByRole('button', { name: 'Send signal' })).toHaveCount(0);
  completed = true;
  await expect(canvas.getByRole('button', { name: /Workflow completed/ })).toBeVisible({ timeout: 10_000 });
  await expect(canvas.getByRole('button', { name: /Waiting for approval/ })).toHaveCount(0);
  await expect(modelCheck).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Back to Operate' }).click();
  await expect(page).toHaveURL(/\/operate$/);
});

test('native stop confirms and sends the exact Run ID, never the latest', async ({ page }) => {
  const workflowId = 'external-approval';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const otherRunId = 'acefd1dd-94cc-45d5-a8f9-abfaacfe6508';
  let stopped = false;
  const requests: string[] = [];
  await page.route('**/api/executions/temporal', (route) => route.fulfill({ json: { items: [
    { workflowId, runId, status: stopped ? 'terminated' : 'running', type: 'Approval',
      nativeTraceAvailable: true, nativeActionsAvailable: !stopped },
    { workflowId, runId: otherRunId, status: 'continued_as_new', type: 'Approval',
      nativeTraceAvailable: true, nativeActionsAvailable: false },
  ] } }));
  await page.route('**/api/executions/**/terminate', (route) => {
    requests.push(new URL(route.request().url()).pathname);
    stopped = true;
    return route.fulfill({ status: 202, json: { workflowId, runId, status: 'accepted' } });
  });
  await login(page);
  await page.goto('http://127.0.0.1:4180/operate');
  const board = page.getByRole('region', { name: 'Runs board' });
  const row = board.getByRole('row').filter({ has: page.getByRole('button', { name: `Copy runId ${runId}` }) });
  const older = board.getByRole('row').filter({ has: page.getByRole('button', { name: `Copy runId ${otherRunId}` }) });
  await expect(row.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Reset', exact: true })).toHaveCount(0);
  await expect(older.getByRole('button', { name: 'Terminate', exact: true })).toHaveCount(0);

  const dismiss = page.waitForEvent('dialog').then((dialog) => dialog.dismiss());
  await row.getByRole('button', { name: 'Terminate', exact: true }).click();
  await dismiss;
  expect(requests).toEqual([]);

  const accept = page.waitForEvent('dialog').then(async (dialog) => {
    const message = dialog.message();
    await dialog.accept();
    expect(message).toContain(runId);
  });
  await row.getByRole('button', { name: 'Terminate', exact: true }).click();
  await accept;
  await expect(page.getByRole('main', { name: 'Operate' }).getByRole('status')).toContainText('Termination requested');
  expect(requests).toEqual([`/api/executions/temporal/${workflowId}/${runId}/terminate`]);
  await expect(row.getByRole('button', { name: 'Terminate', exact: true })).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`operate holds the identity in ${theme}`, async ({ page }) => {
    await login(page);
    await page.addInitScript((wanted) => localStorage.setItem('metis-theme', wanted), theme);
    await page.goto('http://127.0.0.1:4180/operate');
    await expect(
      page.locator('section[aria-label="Runs board"] tbody tr', { hasText: 'exec_seeded_1' }),
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);

    // Baselines are recorded on macOS (the design workstation); the volatile
    // time cells are masked so the picture stays stable.
    if (process.platform === 'darwin') {
      await expect(page).toHaveScreenshot(`operate-${theme}.png`, {
        fullPage: false,
        mask: [
          page.locator('.runs-table td:nth-child(3)'),
          page.locator('section[aria-label="Schedules"] td:nth-child(4)'),
        ],
      });
    }
  });
}
