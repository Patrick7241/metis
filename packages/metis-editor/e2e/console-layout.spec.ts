/*
 * Copyright 2026 Seillen Ltd
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

for (const [locale, theme, width] of [['zh-CN', 'dark', 375], ['en', 'light', 320], ['en', 'dark', 834], ['zh-CN', 'light', 1440]] as const) {
  test(`console keeps its first actions inside the layout at ${width}px in ${locale}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 820 });
    await login(page);
    await page.evaluate(({ locale, theme }) => {
      localStorage.setItem('metis-locale', locale);
      localStorage.setItem('metis-theme', theme);
    }, { locale, theme });
    const origin = 'http://127.0.0.1:4180';
    for (const [path, selector] of [
      ['/', '.overview-recent'], ['/workflows', '.wf-card'], ['/operate', '.run-record'], ['/reviews', '.review-actions button'],
    ] as const) {
      await page.goto(origin + path);
      await expect(page.locator(selector).first()).toBeVisible();
      const viewport = await page.locator('main.shell-main').evaluate((main) => ({
        viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth,
        main: main.clientWidth, content: main.scrollWidth,
      }));
      expect(viewport.page).toBe(viewport.viewport);
      expect(viewport.content).toBeLessThanOrEqual(viewport.main + 1);
      if (path === '/reviews') await expect(page.locator('.review-actions button').first()).toBeInViewport({ ratio: 1 });
    }
    await page.goto(`${origin}/operate`);
    const board = page.locator('.run-explorer-table');
    const running = board.locator('.run-record').filter({ hasText: 'exec_seeded_running' });
    const reset = running.locator('.run-record-actions button').last();
    await expect(reset).toBeInViewport({ ratio: 1 });
    expect(await board.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(await board.evaluate((el) => el.clientWidth + 1));
  });
}