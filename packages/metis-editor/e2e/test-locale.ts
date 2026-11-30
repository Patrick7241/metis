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
import type { BrowserContextOptions } from '@playwright/test';
import { LOCALE_KEY } from '../src/i18n.js';

/** Existing browser specs use English labels. Locale specs start with empty storage. */
export const englishStorageState: BrowserContextOptions['storageState'] = {
  cookies: [],
  origins: ['http://127.0.0.1:4180', 'http://127.0.0.1:4190', 'http://127.0.0.1:3002', 'http://localhost:3002'].map((origin) => ({
    origin,
    localStorage: [{ name: LOCALE_KEY, value: 'en' }],
  })),
};