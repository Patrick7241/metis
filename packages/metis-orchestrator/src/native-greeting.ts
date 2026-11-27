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
import type { NativeGreetingConversation, NativeRunStep } from '@mindlynx/metis-ports';

const GREETING = '你好';
const MAX_REPLY_LENGTH = 500;
const stepLabels = new Map([
  ['Started', '开始'], ['greet_in_chinese', GREETING], ['Workflow completed', '流程结束'],
  ['Workflow failed', '流程失败'], ['Workflow terminated', '流程已终止'], ['Workflow cancelled', '流程已取消'],
]);

export function isNativeGreeting(description: { type: string; taskQueue: string }): boolean {
  return description.type === 'GreetingApproval' && description.taskQueue === 'metis-native-greeting-demo';
}

/** Only surface the greeting contract. Never serialize arbitrary run/query payloads. */
export async function readNativeGreeting(
  description: { type: string; taskQueue: string; status: { name: string } },
  readStatus: () => Promise<unknown>,
  readResult: () => Promise<unknown>,
): Promise<NativeGreetingConversation | undefined> {
  if (!isNativeGreeting(description)) return undefined;
  if (description.status.name === 'RUNNING') {
    const state = await readStatus();
    if (state && typeof state === 'object' && 'stage' in state && state.stage === 'awaiting_reply'
      && 'greeting' in state && state.greeting === GREETING) {
      return { stage: 'awaiting_reply', greeting: GREETING };
    }
  }
  if (description.status.name === 'COMPLETED') {
    const result = await readResult();
    if (result && typeof result === 'object' && 'greeting' in result && result.greeting === GREETING
      && 'reply' in result && typeof result.reply === 'string' && result.reply.trim().length > 0
      && result.reply.length <= MAX_REPLY_LENGTH && 'dialogue' in result
      && result.dialogue === `流程：${GREETING}\n审批回复：${result.reply}`) {
      return { stage: 'completed', greeting: GREETING, reply: result.reply, dialogue: result.dialogue };
    }
  }
  return undefined;
}

export function localizeGreetingSteps(steps: NativeRunStep[], greeting: NativeGreetingConversation | undefined): NativeRunStep[] {
  const translated = steps.map((step) => {
    if (step.kind === 'update' && step.label === 'Update: submit_reply') {
      return { ...step, id: 'greeting-reply', label: '收到审批回复' };
    }
    return { ...step, label: stepLabels.get(step.label) ?? step.label };
  });
  if (greeting?.stage === 'awaiting_reply' && !translated.some((step) => step.id === 'greeting-reply')) {
    translated.push({ id: 'greeting-reply', label: '等待人工审批回复', state: 'waiting', kind: 'business' });
  }
  return translated;
}