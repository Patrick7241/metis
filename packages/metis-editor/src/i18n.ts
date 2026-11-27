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
import { create } from 'zustand';
import { zhCN } from './messages.js';

export type Locale = 'zh-CN' | 'en';
export type Message = keyof typeof zhCN;
export type Translate = (message: Message, values?: Record<string, string | number>) => string;

export const LOCALE_KEY = 'metis-locale';
export const DEFAULT_LOCALE: Locale = 'zh-CN';

export const resolveLocale = (stored: string | null | undefined): Locale => stored === 'en' ? 'en' : DEFAULT_LOCALE;

export function translator(locale: Locale): Translate {
  return (message, values) => {
    const text = locale === 'en' ? message : zhCN[message];
    return values ? text.replace(/\{(\w+)\}/g, (token, key: string) => Object.hasOwn(values, key) ? String(values[key]) : token) : text;
  };
}

const translations = { en: translator('en'), 'zh-CN': translator('zh-CN') };

function readLocale(): Locale {
  try {
    return resolveLocale(globalThis.localStorage?.getItem(LOCALE_KEY));
  } catch {
    return DEFAULT_LOCALE;
  }
}

interface LocaleState {
  locale: Locale;
  setLocale(locale: Locale): void;
}

export const useLocale = create<LocaleState>((set) => ({
  locale: readLocale(),
  setLocale(locale) {
    try {
      globalThis.localStorage?.setItem(LOCALE_KEY, locale);
    } catch {
      // Storage can be blocked; keep the selected language for this visit.
    }
    syncDocumentLanguage(locale);
    set({ locale });
  },
}));

export function syncDocumentLanguage(locale = useLocale.getState().locale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

export function useI18n() {
  const locale = useLocale((state) => state.locale);
  return { locale, t: translations[locale] };
}

const statusMessages = {
  all: 'All', active: 'active', paused: 'paused', published: 'Published', draft: 'Draft',
  running: 'running', waiting: 'waiting', scheduled: 'scheduled', completed: 'completed', failed: 'failed',
  canceled: 'canceled', cancelled: 'cancelled', terminated: 'terminated', timedout: 'timed out',
  continuedasnew: 'continued as new', unknown: 'Outcome not recorded',
} as const satisfies Record<string, Message>;

export function statusText(status: string, t: Translate): string {
  const normalized = status.toLowerCase().replace(/[ _-]/g, '');
  if (Object.hasOwn(statusMessages, normalized)) return t(statusMessages[normalized as keyof typeof statusMessages]);
  return status.replaceAll('_', ' ');
}