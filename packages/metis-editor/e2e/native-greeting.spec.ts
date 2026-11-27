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
import { login, selectLanguage } from './helpers.js';

test('the native greeting takes a typed reply and shows the recorded dialogue', async ({ page }) => {
  const workflowId = 'greeting-demo';
  const runId = '8c4502ce-9dd9-4c67-8812-f0cc4f036add';
  const reply = '你好，我同意。';
  let finished = false;
  const apiPath = `/api/executions/temporal/${workflowId}/${runId}`;
  await page.route(`**${apiPath}/trace`, (route) => route.fulfill({ json: {
    workflowId, runId, workflowType: 'GreetingApproval', status: finished ? 'COMPLETED' : 'RUNNING',
    steps: [
      { id: '1', label: '开始', state: 'completed' },
      { id: '2', label: '你好', state: 'completed', kind: 'activity', events: [{ id: '2', phase: 'completed' }] },
      finished
        ? { id: 'greeting-reply', label: '收到审批回复', state: 'completed', kind: 'update', events: [
          { id: '14', phase: 'accepted' }, { id: '15', phase: 'completed' },
        ] }
        : { id: 'greeting-reply', label: '等待人工审批回复', state: 'waiting', kind: 'business' },
    ],
    greeting: finished ? { stage: 'completed', greeting: '你好', reply, dialogue: `流程：你好\n审批回复：${reply}` }
      : { stage: 'awaiting_reply', greeting: '你好' },
    truncated: false,
  } }));
  await page.route(`**${apiPath}/greeting-reply`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ reply });
    finished = true;
    return route.fulfill({ json: { workflowId, runId, status: 'submitted' } });
  });

  await login(page);
  await selectLanguage(page, '简体中文');
  await page.goto(`http://127.0.0.1:4180/operate/temporal/${workflowId}/${runId}`);
  const approval = page.getByRole('region', { name: '等待人工审批' });
  await expect(approval.getByText('流程：你好')).toBeVisible();
  const details = page.getByRole('region', { name: '节点详情' });
  await page.getByRole('button', { name: /你好.*已完成/ }).click();
  await expect(details.getByRole('heading', { name: '你好' })).toBeVisible();
  await details.getByLabel('选择节点').selectOption('greeting-reply');
  await expect(details).toContainText('等待中');
  const submit = approval.getByRole('button', { name: '提交回复' });
  await expect(submit).toBeDisabled();
  await approval.getByRole('textbox', { name: '审批回复' }).fill(` ${reply} `);
  await submit.click();
  await expect(page.getByRole('region', { name: '最终对话' })).toContainText(`审批回复：${reply}`);
  await expect(approval).toHaveCount(0);
  await expect(details.getByRole('heading', { name: '收到审批回复' })).toBeVisible();
  await expect(details.getByText('#15')).toBeVisible();
});