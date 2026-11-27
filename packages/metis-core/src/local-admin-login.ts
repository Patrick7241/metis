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

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { CoreDependencies } from './server.js';

const LOOPBACK = '127.0.0.1';

function directLocalRequest(request: FastifyRequest): boolean {
  const { socket } = request.raw;
  if (socket.localAddress !== LOOPBACK || socket.remoteAddress !== LOOPBACK || !socket.localPort) return false;
  const host = `${LOOPBACK}:${socket.localPort}`;
  const headers = request.headers;
  const forwarded = Object.keys(headers).some((name) =>
    name === 'forwarded' || name === 'x-real-ip' || name.startsWith('x-forwarded-'));
  // Host blocks DNS rebinding. Origin and Fetch Metadata block browser calls
  // from another origin, including another server or port on localhost.
  return !forwarded && headers.host === host && headers.origin === `http://${host}`
    && headers['sec-fetch-site'] === 'same-origin' && headers['sec-fetch-mode'] === 'same-origin'
    && headers['x-metis-local-login'] === '1';
}

/** An explicit local convenience, not a password or token embedded in the editor. */
export function registerLocalAdminLogin(
  app: FastifyInstance,
  deps: Pick<CoreDependencies, 'identity' | 'audit'>,
  secret: string,
): void {
  app.post('/api/auth/local-admin', { bodyLimit: 1024 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!directLocalRequest(request)) return reply.code(403).send({ error: 'direct local sign-in required' });

    const session = await deps.identity.authenticate('admin', secret);
    if (!session || session.userId !== 'admin' || session.role !== 'admin') {
      return reply.code(401).send({ error: 'local admin sign-in not available' });
    }
    await deps.audit?.record({
      tenantId: session.tenantId,
      actor: session.userId,
      action: 'auth.login',
      entityType: 'user',
      entityId: session.userId,
      outcome: 'ok',
      detail: { method: 'local-auto-login' },
    });
    return reply.send({ token: deps.identity.issueToken(session), session });
  });
}