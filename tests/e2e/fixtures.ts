import { test as base } from '@playwright/test';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import type { DatabaseSnapshot, FixtureCollection, TestServerInfo } from './test-server.js';

type OpsTrack = TestServerInfo & {
  expireSessions: () => Promise<void>;
  inspect: <Collection extends FixtureCollection>(
    collection: Collection,
    id: string,
  ) => Promise<DatabaseSnapshot<Collection>>;
};

export const test = base.extend<{ opsTrack: OpsTrack }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture dependencies from this pattern.
  opsTrack: async ({}, use) => {
    const server = fork(new URL('./test-server.ts', import.meta.url), {
      execArgv: ['--import', 'tsx'],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    const exit = once(server, 'exit');
    const receive = () =>
      Promise.race([
        once(server, 'message').then(([message]): unknown => message),
        exit.then(() => {
          throw new Error('Isolated browser test server exited before replying.');
        }),
      ]);

    try {
      const info = (await receive()) as TestServerInfo;
      await use({
        ...info,
        async inspect(collection, id) {
          const reply = receive();
          server.send({ type: 'inspect', collection, id });
          return (await reply) as DatabaseSnapshot<typeof collection>;
        },
        async expireSessions() {
          const reply = receive();
          server.send('expire');
          if ((await reply) !== 'expired') throw new Error('Could not expire the browser session.');
        },
      });
    } finally {
      if (server.connected) server.disconnect();
      await exit;
    }
    if (server.exitCode !== 0)
      throw new Error('Isolated browser test server exited unsuccessfully.');
  },
  baseURL: async ({ opsTrack }, use) => {
    await use(opsTrack.origin);
  },
});

export { expect } from '@playwright/test';
