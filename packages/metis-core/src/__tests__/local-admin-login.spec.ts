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

import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SingleTenantIdentity } from '@mindlynx/metis-ports';
import { buildCoreServer } from '../server.js';

const secret = 'test-private-password';
const path = '/api/auth/local-admin';
const identity = () => SingleTenantIdentity.create('t1', [{ userId: 'admin', secret, role: 'admin' }]);

describe('local admin auto sign-in', () => {
  let app: ReturnType<typeof buildCoreServer>;
  let origin: string;

  beforeAll(async () => {
    app = buildCoreServer({ identity: await identity(), localAdminSecret: secret, logger: false });
    origin = await app.listen({ host: '127.0.0.1', port: 0 });
  });

  afterAll(async () => { await app?.close(); });

  function post(override: Record<string, string> = {}) {
    return new Promise<{ status?: number; body: string; cache?: string }>((resolve, reject) => {
      const req = request(origin + path, {
        method: 'POST',
        headers: {
          origin,
          'sec-fetch-mode': 'same-origin',
          'sec-fetch-site': 'same-origin',
          'x-metis-local-login': '1',
          ...override,
        },
      }, (res) => {
        res.setEncoding('utf8');
        let body = '';
        res.on('data', (chunk: string) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body, cache: res.headers['cache-control'] }));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end();
    });
  }

  it('is not registered on the normal password-only server', async () => {
    const disabled = buildCoreServer({ identity: await identity(), logger: false });
    try {
      expect((await disabled.inject({ method: 'POST', url: path })).statusCode).toBe(404);
    } finally {
      await disabled.close();
    }
  });

  it('issues an ordinary revocable admin session, not the configured password', async () => {
    const result = await post();
    expect(result.status).toBe(200);
    expect(result.cache).toBe('no-store');
    expect(result.body).not.toContain(secret);
    const { token, session } = JSON.parse(result.body);
    expect(session).toEqual({ userId: 'admin', role: 'admin', tenantId: 't1' });
    const headers = { authorization: `Bearer ${token}` };
    const me = () => app.inject({ url: '/api/auth/me', headers });
    expect((await me()).json()).toEqual(session);
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers })).statusCode).toBe(204);
    expect((await me()).statusCode).toBe(401);
  });

  const deniedHeaders: [string, string][] = [
    ['host', 'dev.example.test'],
    ['origin', 'http://127.0.0.1:7788'],
    ['origin', ''],
    ['sec-fetch-site', 'cross-site'],
    ['sec-fetch-mode', 'cors'],
    ['x-metis-local-login', ''],
    ['forwarded', 'for=127.0.0.1'],
    ['x-forwarded-for', '127.0.0.1'],
    ['x-forwarded-host', '127.0.0.1'],
    ['x-real-ip', '127.0.0.1'],
  ];

  it.each(deniedHeaders)('does not issue a token for %s: %s', async (name, value) => {
    const result = await post({ [name]: value });
    expect(result.status).toBe(403);
    expect(JSON.parse(result.body)).not.toHaveProperty('token');
  });
});