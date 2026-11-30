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
 * Writing a step in the workbench: the editor, the layout, the way out.
 *
 * The two tests that RUN code live in e2e-full instead, because this harness
 * stubs execution - a stubbed run cannot produce a JavaScript syntax error, so
 * asserting a marked line here would prove nothing.
 *
 * Driven in a browser because none of it can be unit-tested: Monaco reaches for
 * `window` at import time and this repository's unit suite ships no DOM. The pure parts that CAN be
 * tested without one - which grammar a field gets, which line an error blames,
 * who owns the insert handle - have their own specs.
 */
import { test, expect } from '@playwright/test';
import { login, addStep, editStep } from './helpers.js';

const openWorkbench = async (page: import('@playwright/test').Page) => {
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /Code/);
  await editStep(page);
  await expect(page.locator('.modal.modal-wide')).toBeVisible();
};

test('the editor replaces the textarea and shows line numbers', async ({ page }) => {
  await login(page);
  await openWorkbench(page);

  const editor = page.locator('.modal .monaco-editor');
  await expect(editor).toBeVisible();
  await expect(editor.locator('.margin-view-overlays')).toBeVisible();

  // Monaco DOES have a textarea - a hidden `.ime-text-area` for keyboard and
  // IME - and it is exactly why the variable palette needs a registered handle
  // rather than the DOM insert that serves ordinary fields: it would pass an
  // `instanceof HTMLTextAreaElement` check and then swallow the insert, because
  // the model is the source of truth and that textarea is not. What must NOT
  // exist is a plain textarea holding the value: two things editing one field.
  await expect(editor.locator('textarea:not(.ime-text-area)')).toHaveCount(0);
});

test('double-click opens the node with input, parameters and output side by side', async ({
  page,
}) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /Code/);
  const node = page.locator('.metis-node').first();
  const transform = () => page.locator('.react-flow__viewport').evaluate((el) => (el as HTMLElement).style.transform);
  const before = await transform();
  await node.dblclick();
  const dialog = page.getByRole('dialog', { name: 'Code' });
  const panes = dialog.locator('.node-detail-pane');
  await expect(panes.locator('h3')).toHaveText(['Node input', 'Node parameters', 'Node output']);
  const leftEdges = await panes.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
  expect(leftEdges[0]).toBeLessThan(leftEdges[1]!);
  expect(leftEdges[1]).toBeLessThan(leftEdges[2]!);
  await dialog.getByRole('button', { name: 'Back to canvas' }).click();
  expect(await transform()).toBe(before);
});

test('Escape closes the workbench and hands focus back', async ({ page }) => {
  await login(page);
  await openWorkbench(page);

  await page.keyboard.press('Escape');
  await expect(page.locator('.modal.modal-wide')).toHaveCount(0);
  // Back on the node, not lost at the top of the document.
  await expect(page.locator('.react-flow__node').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Code' })).toBeVisible();
});

test('a code step has exactly one configuration and test surface', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await addStep(page, /Code/);
  await page.locator('.metis-node').first().click();
  await expect(page.getByLabel('Sample input JSON')).toHaveCount(0);
  await page.locator('.metis-node').first().getByRole('button', { name: 'Edit step' }).click();
  await expect(page.getByLabel('Sample input JSON')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Run this step' })).toHaveCount(1);
});

test('on a narrow screen node details start with parameters and switch panes without leaving', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await login(page);
  await openWorkbench(page);
  const details = page.getByRole('dialog', { name: 'Code' });
  await expect(details.getByRole('region', { name: 'Node parameters' })).toBeVisible();
  await expect(details.getByRole('region', { name: 'Node input' })).toBeHidden();
  await details.getByRole('button', { name: 'Node input' }).click();
  await expect(details.getByRole('textbox', { name: 'Sample input JSON' })).toBeVisible();
  await details.getByRole('button', { name: 'Node output' }).click();
  await expect(details.getByRole('region', { name: 'Node output' })).toBeVisible();
  await details.getByRole('button', { name: 'Node parameters' }).click();
  await details.getByRole('button', { name: 'Run this step' }).click();
  await expect(details.getByRole('region', { name: 'Node output' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
