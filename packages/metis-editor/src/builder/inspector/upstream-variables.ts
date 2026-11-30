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
 * The variables an upstream step passes to the one being configured. We walk
 * edges backwards from the target node ring by ring (direct parents first),
 * so the closest data is offered first; runtime resolution is global, but the
 * picker only offers what actually flows in. Each variable carries the
 * canonical `{{node-<uuid>.data.<key>}}` reference the engine resolves.
 *
 * ponytail: BFS over the real graph (the origin shipped only an array-order
 * approximation). Cap the walk so a pathological cycle can never spin.
 */
import type { CatalogueEntry, JsonSchema, WorkflowEdge, WorkflowNode } from '../../api.js';
import type { Locale } from '../../i18n.js';
import { stepDisplayName } from '../node-copy.js';
import { declaredOutputFields, jsonTypeOf } from './sample-outputs.js';

const MAX_DISTANCE = 12;

export interface UpstreamVariable {
  key: string;
  type?: string;
  reference: string;
  preview?: string;
}

export interface UpstreamSource {
  nodeId: string;
  label: string;
  category: string;
  distance: number;
  variables: UpstreamVariable[];
}

/** Follow one alias hop so an aliased node type inherits its target's schema. */
export function entryFor(catalogue: CatalogueEntry[], node: WorkflowNode): CatalogueEntry | undefined {
  const direct = catalogue.find((candidate) => candidate.type === node.type);
  if (direct?.alias_of) {
    return catalogue.find((candidate) => candidate.type === direct.alias_of) ?? direct;
  }
  return direct;
}

/** Property names a node type's outputSchema advertises. */
function schemaFields(schema: JsonSchema | undefined): { key: string; type?: string }[] {
  return Object.entries(schema?.properties ?? {}).map(([key, property]) => ({
    key,
    type: property.type,
  }));
}

function variablesFor(node: WorkflowNode, entry: CatalogueEntry | undefined): UpstreamVariable[] {
  // Precedence: instance-declared outputs > catalogue schema > a generic
  // whole-payload chip so every upstream step always offers something.
  const fields = declaredOutputFields(node);
  const chosen = fields.length > 0 ? fields : schemaFields(entry?.outputSchema);
  if (chosen.length === 0) {
    return [{ key: 'data', reference: `{{${node.id}.data}}` }];
  }
  return chosen.map((field) => ({
    key: field.key,
    type: field.type,
    reference: `{{${node.id}.data.${field.key}}}`,
  }));
}

/** Dotted paths match the runtime resolver. Do not advertise unsupported object keys. */
export function withObservedVariables(source: UpstreamSource, output: unknown): UpstreamSource {
  const variables: UpstreamVariable[] = [];
  const visit = (value: unknown, prefix: string, depth: number) => {
    if (!value || typeof value !== 'object' || depth >= 3) return;
    // An array is addressable by index. A sample of its first item is enough
    // to expose its shape without turning a long dataset into a field list.
    const entries = Array.isArray(value) ? Object.entries(value.slice(0, 1)) : Object.entries(value);
    for (const [part, child] of entries) {
      if (variables.length >= 40) break;
      if (!/^[a-z0-9_-]+$/i.test(part) || ['__proto__', 'prototype', 'constructor'].includes(part)) continue;
      const key = prefix ? `${prefix}.${part}` : part;
      const preview = child === null || typeof child !== 'object' ? JSON.stringify(child)?.slice(0, 100) : undefined;
      variables.push({ key, type: jsonTypeOf(child), preview, reference: `{{${source.nodeId}.data.${key}}}` });
      visit(child, key, depth + 1);
    }
  };
  visit(output, '', 0);
  const whole = { key: 'data', type: jsonTypeOf(output), reference: `{{${source.nodeId}.data}}` };
  const distinct = new Map([...variables, ...source.variables, whole].reverse().map((variable) => [variable.reference, variable]));
  return { ...source, variables: [...distinct.values()].reverse() };
}

export function collectUpstreamVariables(input: {
  nodeId: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  catalogue: CatalogueEntry[];
  locale?: Locale;
}): UpstreamSource[] {
  const { nodeId, nodes, edges, catalogue, locale } = input;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parentsOf = (id: string) =>
    edges.filter((edge) => edge.target === id).map((edge) => edge.source);

  const distance = new Map<string, number>();
  let ring = parentsOf(nodeId);
  let depth = 1;
  while (ring.length > 0 && depth <= MAX_DISTANCE) {
    const next: string[] = [];
    for (const id of ring) {
      if (id === nodeId || distance.has(id)) continue;
      distance.set(id, depth);
      next.push(...parentsOf(id));
    }
    ring = next;
    depth += 1;
  }

  const sources: UpstreamSource[] = [];
  for (const [id, dist] of distance) {
    const node = byId.get(id);
    if (!node) continue;
    const entry = entryFor(catalogue, node);
    sources.push({
      nodeId: id,
      label: locale === 'zh-CN' ? stepDisplayName(node.type, node.data?.label, entry, locale) : node.data?.label ?? node.type,
      category: entry?.category ?? 'app',
      distance: dist,
      variables: variablesFor(node, entry),
    });
  }
  // Closest first; stable by label within a ring for a predictable order.
  sources.sort((a, b) => a.distance - b.distance || a.label.localeCompare(b.label));
  return sources;
}
