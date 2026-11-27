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
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CatalogueEntry } from '../api.js';
import { catalogueCopy, fieldCopy, optionCopy, stepDisplayName } from '../builder/node-copy.js';
import { outputPorts } from '../builder/node-visual.js';
import { translator } from '../i18n.js';

const { entries } = JSON.parse(readFileSync(new URL('../../../metis-catalogue/src/nodeTypes.v1.json', import.meta.url), 'utf8')) as { entries: CatalogueEntry[] };

describe('node presentation copy', () => {
  it('covers names, descriptions and existing guides for all selectable built-ins', () => {
    for (const entry of entries.filter((item) => item.handler_status === 'ready' && !item.alias_of)) {
      const copy = catalogueCopy(entry.type, entry, 'zh-CN');
      expect(copy.name, entry.type).toMatch(/\p{Script=Han}/u);
      expect(copy.summary, entry.type).toMatch(/\p{Script=Han}/u);
      if (entry.docs) expect(copy.guide, entry.type).toMatch(/\p{Script=Han}/u);
    }
  });

  it('does not change custom names, unrecognized content or input values', () => {
    const approval = entries.find((entry) => entry.type === 'approval');
    expect(stepDisplayName('approval', 'Approval', approval, 'zh-CN')).toBe('人工审批');
    expect(stepDisplayName('approval', 'Refund review', approval, 'zh-CN')).toBe('Refund review');
    expect(stepDisplayName('approval', 'Approval', approval, 'en')).toBe('Approval');
    const role = { title: 'Who may approve', enum: ['admin', 'editor'], default: 'admin' };
    expect(fieldCopy('approval', 'approverRole', role, 'zh-CN').label).toBe('谁可以审批');
    expect(optionCopy('approval', role.enum[1]!, 'zh-CN')).toBe('编辑者');
    expect(role).toEqual({ title: 'Who may approve', enum: ['admin', 'editor'], default: 'admin' });
    const unknown = { type: 'external', category: 'integration', tier: 'open', palette: { label: 'Vendor', description: 'Custom text' } };
    expect(catalogueCopy(unknown.type, unknown, 'zh-CN')).toMatchObject({ name: 'Vendor', summary: 'Custom text' });
  });

  it('translates built-in branch text without translating identifiers or custom branches', () => {
    const config = { switchOptions: [{ id: 'qualifies', name: 'Custom branch' }] };
    const zh = outputPorts('switch', config, translator('zh-CN'));
    expect(zh).toMatchObject([{ id: 'source-qualifies', label: 'Custom branch' }, { id: 'source-default', label: '否则' }]);
    expect(zh.map((port) => port.id)).toEqual(outputPorts('switch', config).map((port) => port.id));
  });
});