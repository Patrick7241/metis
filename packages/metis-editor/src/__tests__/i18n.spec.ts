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
import { describe, expect, it } from 'vitest';
import { resolveLocale, statusText, translator } from '../i18n.js';
import { zhCN } from '../messages.js';
import { durationBetween, timeAgo } from '../runs/format.js';

describe('console localisation', () => {
  it('defaults to Simplified Chinese and accepts stored English', () => {
    expect(resolveLocale(null)).toBe('zh-CN');
    expect(resolveLocale('invalid')).toBe('zh-CN');
    expect(resolveLocale('zh-CN')).toBe('zh-CN');
    expect(resolveLocale('en')).toBe('en');
  });

  it('keeps placeholders in both languages and never substitutes within user data', () => {
    const tokens = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(([token]) => token).sort();
    for (const [source, translated] of Object.entries(zhCN)) {
      expect(tokens(translated), source).toEqual(tokens(source));
    }
    const reply = '通过 {text}\nApproved $&';
    expect(translator('en')('Approval reply: {text}', { text: reply })).toBe(`Approval reply: ${reply}`);
    expect(translator('zh-CN')('Approval reply: {text}', { text: reply })).toBe(`审批回复：${reply}`);
  });

  it('normalises Temporal status aliases and formats time in the selected language', () => {
    expect(statusText('TIMED_OUT', translator('zh-CN'))).toBe('超时');
    expect(statusText('ContinuedAsNew', translator('en'))).toBe('continued as new');
    expect(statusText('CUSTOM', translator('en'))).toBe('CUSTOM');
    const start = '2026-01-01T00:00:00Z';
    const end = '2026-01-01T00:02:00Z';
    expect(timeAgo(start, Date.parse(end))).toBe('2 分钟前');
    expect(timeAgo(start, Date.parse(end), 'en')).toBe('2m ago');
    expect(durationBetween(start, end)).toBe('2 分钟');
    expect(durationBetween(start, end, 'en')).toBe('2m');
  });
});