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

import { expect, test } from '@playwright/test';

const base = 'http://127.0.0.1:4180';

test('local auto sign-in replaces a stale token and returns to the requested page', async ({ page, request }) => {
  const issued = await request.post(`${base}/api/auth/login`, { data: { userId: 'jeremy', secret: 'pw' } });
  expect(issued.ok()).toBe(true);
  const { token } = await issued.json();
  let requests = 0;
  await page.route('**/api/auth/local-admin', async (route) => {
    requests += 1;
    expect(route.request().headers()['x-metis-local-login']).toBe('1');
    expect(route.request().postData()).toBeNull();
    await route.fulfill({ json: { token } });
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded-token')) return;
    localStorage.setItem('metis-token', 'expired-session');
    sessionStorage.setItem('seeded-token', 'true');
  });
  await page.goto(`${base}/operate`);
  await expect(page.getByRole('heading', { name: 'Operate', exact: true })).toBeVisible();
  await expect(page).toHaveURL(`${base}/operate`);
  expect(requests).toBe(1);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Password')).toHaveValue('');
  expect(requests).toBe(1);
});

test('the password form still works when local auto sign-in is off', async ({ page }) => {
  await page.goto(`${base}/operate`);
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.getByLabel('User').fill('jeremy');
  await page.getByLabel('Password').fill('pw');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Operate', exact: true })).toBeVisible();
  await expect(page).toHaveURL(`${base}/operate`);
});