import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const host = '127.0.0.1';

async function listen(server: Server) {
  server.listen(0, host);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.');
  return address.port;
}

try {
  let databaseAttempts = 0;
  const databaseEndpoint = createServer((socket) => {
    databaseAttempts++;
    socket.destroy();
  });
  const mongoPort = await listen(databaseEndpoint);
  try {
    const reservation = createServer();
    const apiPort = await listen(reservation);
    await promisify(reservation.close.bind(reservation))();
    const origin = `http://${host}:${apiPort}`;
    const entry = fileURLToPath(new URL('../../apps/api/dist/server.js', import.meta.url));
    await assert.rejects(
      promisify(execFile)(process.execPath, [entry], {
        env: {
          NODE_ENV: 'test',
          HOST: host,
          PORT: String(apiPort),
          APP_ORIGIN: origin,
          MONGODB_URI: `mongodb://${host}:${mongoPort}`,
          MONGODB_DB_NAME: 'opstrack_test_' + randomBytes(12).toString('hex'),
          SESSION_SECRET: randomBytes(32).toString('base64url'),
        },
        timeout: 8000,
        windowsHide: true,
      }),
      {
        code: 1,
        stdout: '',
        stderr: /^OpsTrack startup failed\. Check the MongoDB service and listener settings\.\s*$/,
      },
    );
    assert.ok(databaseAttempts > 0, 'Expected the driver to reach the failing endpoint.');
    await assert.rejects(
      fetch(`${origin}/api/v1/health/live`, { signal: AbortSignal.timeout(2000) }),
      (error) => {
        const cause = error instanceof TypeError && error.cause;
        return cause instanceof Error && 'code' in cause && cause.code === 'ECONNREFUSED';
      },
    );
    console.log(
      'Startup outage PASS: database connection attempted, sanitized exit 1, API port closed.',
    );
  } finally {
    await promisify(databaseEndpoint.close.bind(databaseEndpoint))();
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
