/*
 * Copyright 2026 Seillen Ltd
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
import { login, selectLanguage } from './helpers.js';

test.use({ storageState: { cookies: [], origins: [] } });

test('defaults to Chinese, switches in place, and remembers the language', async ({ page }) => {
  const base = 'http://127.0.0.1:4180';
  const workflowId = 'raw-workflow-name';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const reply = '同意。 Keep this as typed.';
  await page.route(`**/api/executions/temporal/${workflowId}/${runId}/trace`, (route) => route.fulfill({ json: {
    workflowId, runId, workflowType: 'GreetingApproval', status: 'COMPLETED', truncated: false,
    greeting: { stage: 'completed', greeting: '你好', reply, dialogue: `流程：你好\n审批回复：${reply}` },
    steps: [
      { id: '5', label: 'greet_in_chinese', state: 'completed', kind: 'activity' },
      { id: 'greeting-reply', label: '收到审批回复', state: 'completed', kind: 'update', events: [
        { id: '8', at: '2026-01-01T00:00:00.000Z', phase: 'accepted' },
      ] },
    ],
  } }));

  await page.goto(`${base}/login`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await page.getByLabel('用户名').fill('jeremy');
  await page.getByLabel('密码').fill('pw');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Temporal 概览' })).toBeVisible();
  await page.getByRole('link', { name: '运行管理', exact: true }).click();
  await expect(page.getByRole('heading', { name: '运行管理', exact: true })).toBeVisible();
  const language = page.getByRole('button', { name: '语言：简体中文' });
  await language.click();
  await expect(page.getByRole('menuitemradio', { name: '简体中文' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(language).toBeFocused();

  await page.goto(`${base}/operate/temporal/${workflowId}/${runId}`);
  await expect(page.getByRole('region', { name: '只读运行画布' })).toBeVisible();
  await page.getByRole('button', { name: /生成中文问候/ }).click();
  await expect(page.getByRole('region', { name: '节点详情' })).toContainText('greet_in_chinese');
  await page.getByLabel('选择节点').selectOption('greeting-reply');
  await expect(page.getByRole('region', { name: '节点详情' })).toContainText('接受更新');
  await expect(page.getByRole('region', { name: '最终对话' })).toContainText(reply);

  await selectLanguage(page, 'English');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: workflowId })).toBeVisible();
  await expect(page.getByLabel('Select step')).toHaveValue('greeting-reply');
  await expect(page.getByRole('region', { name: 'Step details' })).toContainText('Update accepted');
  await expect(page.getByRole('region', { name: 'Final dialogue' })).toContainText(reply);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Read-only run canvas' })).toBeVisible();
  await selectLanguage(page, '简体中文');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('region', { name: '最终对话' })).toContainText(reply);
});

test('offers the language switch before sign-in and keeps an unsaved draft when switching in the builder', async ({ page }) => {
  await page.goto('http://127.0.0.1:4180/login');
  const language = page.getByRole('button', { name: '语言：简体中文' });
  await language.focus();
  await language.press('ArrowDown');
  const chinese = page.getByRole('menuitemradio', { name: '简体中文' });
  await expect(chinese).toBeFocused();
  await expect(chinese).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'English' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Language: English' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByLabel('User').fill('jeremy');
  await page.getByLabel('Password').fill('pw');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Temporal Overview' })).toBeVisible();

  await page.goto('http://127.0.0.1:4180/workflows/new');
  await page.getByLabel('Workflow name', { exact: true }).fill('New draft 草稿');
  await selectLanguage(page, '简体中文');
  await expect(page.getByLabel('工作流名称')).toHaveValue('New draft 草稿');
  await expect(page.getByRole('button', { name: '保存草稿' })).toBeVisible();
  await page.getByRole('button', { name: '添加步骤', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '添加步骤' }).getByLabel('查找步骤')).toBeVisible();
});

test('translates node search, guides, settings and ports without rewriting stored graph data', async ({ page }) => {
  await login(page);
  await page.goto('http://127.0.0.1:4180/workflows/new');
  await selectLanguage(page, '简体中文');
  await page.getByRole('button', { name: '添加步骤', exact: true }).click();
  const library = page.getByRole('dialog', { name: '添加步骤' });
  const search = library.getByLabel('查找步骤');
  await search.fill('Approval');
  await expect(library.getByRole('button', { name: '人工审批', exact: true })).toBeVisible();
  await search.fill('人工审批');
  const approval = library.getByRole('button', { name: '人工审批', exact: true });
  await expect(approval).toContainText('等待人工决策');
  await approval.click();

  const node = page.locator('.metis-node[data-node-type="approval"]');
  await expect(node.locator('.fnode-name')).toHaveText('人工审批');
  await expect(node.locator('.fnode-port-label').first()).toHaveText('已批准');
  await node.dblclick();
  const inspector = page.locator('.modal-fullscreen');
  const title = inspector.getByLabel('审批事项');
  await title.fill('Refund {{step.data.id}}');
  await inspector.getByText('显示高级选项', { exact: true }).click();
  const role = inspector.getByLabel('谁可以审批');
  await role.selectOption({ label: '编辑者' });
  await expect(role).toHaveValue('editor');
  await inspector.getByRole('tab', { name: '指南' }).click();
  await expect(inspector.getByRole('heading', { name: '使用方法' })).toBeVisible();
  await expect(inspector.getByRole('tabpanel')).toContainText('不会默认通过');
  await page.keyboard.press('Escape');

  await selectLanguage(page, 'English');
  await expect(node.locator('.fnode-name')).toHaveText('Approval');
  await node.dblclick();
  const name = page.getByRole('textbox', { name: 'Step name' });
  await name.fill('Refund review');
  await page.keyboard.press('Escape');
  await selectLanguage(page, '简体中文');
  await expect(node.locator('.fnode-name')).toHaveText('Refund review');
  const request = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/workflows' && req.method() === 'POST');
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  expect((await request).postDataJSON().nodes[0]).toMatchObject({
    type: 'approval', data: { label: 'Refund review', config: { title: 'Refund {{step.data.id}}', approverRole: 'editor' } },
  });
});