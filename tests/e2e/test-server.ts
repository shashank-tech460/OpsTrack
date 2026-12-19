import { randomBytes } from 'node:crypto';
import { on, once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createApp, initializeApiRoutes } from '../../apps/api/src/app.js';
import { provisionAccount, userModel } from '../../apps/api/src/auth/users.js';
import { isDatabaseReady } from '../../apps/api/src/database.js';
import { openTestDatabase } from '../../apps/api/test/test-database.js';

type Account = { email: string; password: string; displayName: string };
export type TestServerInfo = {
  origin: string;
  member: Account;
  secondMember: Account;
  admin: Account;
};

async function run() {
  if (!process.send) throw new Error('Start the isolated API with the browser test fixture.');
  const commands = on(process, 'message', { close: ['disconnect'] });
  const database = await openTestDatabase(process.env.MONGODB_TEST_URI);
  const server = createServer();
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP test server.');
    const origin = `http://127.0.0.1:${address.port}`;
    const config = {
      NODE_ENV: 'test',
      APP_ORIGIN: origin,
      SESSION_SECRET: randomBytes(32).toString('base64url'),
    } as const;
    const routes = await initializeApiRoutes(database.connection, config);
    const users = userModel(database.connection);
    const member = {
      email: 'browser.member@example.test',
      displayName: 'Browser Member',
      password: randomBytes(18).toString('base64url'),
    };
    const admin = {
      email: 'browser.admin@example.test',
      displayName: 'Browser Admin',
      password: randomBytes(18).toString('base64url'),
    };
    const secondMember = {
      email: 'browser.second-member@example.test',
      displayName: 'Second Browser Member',
      password: randomBytes(18).toString('base64url'),
    };
    await provisionAccount(users, { ...member, role: 'member' });
    await provisionAccount(users, { ...secondMember, role: 'member' });
    await provisionAccount(users, { ...admin, role: 'admin' });
    const db = database.connection.db;
    if (!db) throw new Error('Missing isolated browser test database.');

    server.on(
      'request',
      createApp({
        config,
        ...routes,
        checkDatabase: () => isDatabaseReady(database.connection),
        webDirectory: resolve(import.meta.dirname, '../../apps/web/dist'),
        logger: { info: () => {}, error: () => {} },
      }),
    );
    if (!process.connected) return;
    process.send({ origin, member, secondMember, admin } satisfies TestServerInfo);
    for await (const [command] of commands) {
      if (command !== 'expire') throw new Error('Unexpected browser test command.');
      const result = await db
        .collection('sessions')
        .updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      process.send(result.matchedCount === 1 ? 'expired' : 'missing session');
    }
  } finally {
    try {
      if (server.listening) {
        const closed = once(server, 'close');
        server.close();
        server.closeAllConnections();
        await closed;
      }
    } finally {
      await database.cleanup();
    }
  }
}

run().catch((error: unknown) => {
  console.error(error);
  if (process.connected) process.disconnect();
  process.exitCode = 1;
});
