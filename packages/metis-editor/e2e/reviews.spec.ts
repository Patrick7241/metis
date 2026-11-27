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
 * Reviews: the queue derived from a parked run, and the dialog that confirms
 * a decision. The two rules worth holding are the ones a person's money runs
 * through: the values the decision turns on are IN FRONT of the approver at
 * the moment they decide, and a rejection cannot be recorded without a
 * reason. Both were impossible in the window.prompt this replaced.
 */
import { test, expect } from '@playwright/test';
import { login, selectLanguage } from './helpers.js';

test('the queue shows the parked approval with the facts it turns on', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/reviews');

  const row = page.locator('.runs-table tbody tr', { hasText: 'Refund order 4182' });
  await expect(row).toBeVisible();
  await expect(row.locator('.review-fields')).toContainText('Ada Lovelace');
  await expect(row.locator('.review-fields')).toContainText('GBP 250.00');
});

test('rejecting insists on a reason; approving does not', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/reviews');

  const row = page.locator('.runs-table tbody tr', { hasText: 'Refund order 4182' });
  await row.getByRole('button', { name: 'Reject' }).click();

  const dialog = page.getByRole('dialog', { name: 'Reject this request' });
  await expect(dialog).toBeVisible();
  // The amount is in the dialog, not only on the page behind it.
  await expect(dialog.locator('.decision-facts')).toContainText('GBP 250.00');
  await expect(dialog.locator('#decision-reason')).toBeFocused();

  const confirm = dialog.getByRole('button', { name: 'Reject' });
  await expect(confirm).toBeDisabled();
  await dialog.locator('#decision-reason').fill('   ');
  await expect(confirm).toBeDisabled();
  await dialog.locator('#decision-reason').fill('Courier confirmed the damage was ours');
  await expect(confirm).toBeEnabled();

  // Escape backs out without deciding anything.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // An approval stands on the approver's name, so its note stays optional.
  await row.getByRole('button', { name: 'Approve' }).click();
  const approve = page.getByRole('dialog', { name: 'Approve this request' });
  await expect(approve.getByRole('button', { name: 'Approve' })).toBeEnabled();
});

test('a decision acknowledges promptly, then shows the confirmed result without another click', async ({ page }) => {
  await login(page);
  let confirmed = false;
  await page.route('**/api/executions/temporal?**', (route) => confirmed
    ? route.fulfill({ json: { items: [] } })
    : route.continue());
  await page.route('**/api/reviews/history?executionId=exec_seeded_running', (route) => route.fulfill({
    json: { items: confirmed ? [{ executionId: 'exec_seeded_running', workflowName: 'Order approvals', nodeId: 'node-wait', sequence: 22, title: 'Refund order 4182 for GBP 250', decision: 'approved', actor: 'jeremy', reason: 'Checked invoice', at: '2026-07-03T12:20:02.000Z', expired: false }] : [] },
  }));
  await page.goto('http://127.0.0.1:4180/reviews');

  const row = page.locator('.runs-table tbody tr', { hasText: 'Refund order 4182' });
  await row.getByRole('button', { name: 'Approve' }).click();

  const signalled = page.waitForRequest(
    (request) =>
      request.url().includes('/api/executions/exec_seeded_running/signal') &&
      request.method() === 'POST',
  );
  const dialog = page.getByRole('dialog', { name: 'Approve this request' });
  await dialog.getByRole('textbox', { name: 'Note (optional)' }).fill('Checked invoice');
  await dialog.getByRole('button', { name: 'Approve' }).click();

  const request = await signalled;
  // The approver is NOT in the body: the server stamps the session on it.
  const body = JSON.parse(request.postData() ?? '{}');
  expect(body).toMatchObject({ signalType: 'approval', signalParams: { decision: 'approved', reason: 'Checked invoice' } });
  expect(JSON.stringify(body)).not.toContain('signalledBy');
  await expect(page.locator('.toast-message')).toContainText('Decision submitted');
  await expect(row.getByRole('status')).toHaveText('Waiting for workflow confirmation');
  await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  const historyLink = page.getByRole('link', { name: 'View this run’s approval history' });
  await expect(historyLink).toBeFocused();
  await historyLink.click();
  const history = page.getByRole('region', { name: 'Approval history' });
  await expect(history.getByText('Waiting for workflow confirmation')).toBeVisible();
  confirmed = true;
  const receipt = history.getByRole('row', { name: /Refund order 4182/ });
  await expect(receipt).toContainText('Approved');
  await expect(receipt).toContainText('Checked invoice');
  await expect(receipt).toContainText('jeremy');
  await expect(history.getByText('Waiting for workflow confirmation')).toHaveCount(0);
  await page.getByRole('link', { name: /Pending approvals/ }).click();
  await expect(row).toHaveCount(0);
});

test('a failed decision does not lose the note or close the dialog during submission', async ({ page }) => {
  await login(page);
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/executions/exec_seeded_running/signal', async (route) => {
    await hold;
    return route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await page.goto('http://127.0.0.1:4180/reviews');
  await page.getByRole('row', { name: /Refund order 4182/ }).getByRole('button', { name: 'Reject' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reject this request' });
  const note = dialog.getByRole('textbox');
  await note.fill('Duplicate claim');
  await dialog.getByRole('button', { name: 'Reject' }).click();
  try {
    await expect(dialog.getByRole('button', { name: 'Sending' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
  } finally {
    release();
  }
  await expect(dialog.getByRole('alert')).toHaveText('That decision did not go through');
  await expect(note).toHaveValue('Duplicate claim');
  await expect(dialog.getByRole('button', { name: 'Reject' })).toBeEnabled();
});

test('older decisions remain readable on mobile after reload, and link back from the run', async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:4180/reviews');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await selectLanguage(page, '简体中文');
  await page.getByRole('button', { name: '更多', exact: true }).click();
  await page.getByRole('link', { name: '审批历史', exact: true }).click();
  await page.reload();
  const history = page.getByRole('region', { name: '审批历史' });
  const row = history.getByRole('row', { name: /Refund order 3920/ });
  await expect(row).toContainText('已拒绝');
  await expect(row).toContainText('Duplicate claim');
  await expect(row).toContainText('jeremy');
  await expect(row.locator('time')).toHaveAttribute('datetime', '2026-05-02T09:00:03.000Z');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await row.getByRole('link').click();
  await expect(page).toHaveURL(/exec_seeded_reviewed$/);
  await page.getByRole('link', { name: '返回审批' }).click();
  await expect(history.getByRole('row', { name: /Refund order 3920/ })).toBeVisible();
});
