import { once } from 'node:events';
import { access } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createAuthRouter } from './auth/router.js';
import { ConfigurationError, loadConfig } from './config.js';
import { connectDatabase, isDatabaseReady } from './database.js';

async function start(): Promise<void> {
  const config = loadConfig();
  const webDirectory =
    config.NODE_ENV === 'production'
      ? fileURLToPath(new URL('../../web/dist/', import.meta.url))
      : undefined;
  if (webDirectory) {
    await access(join(webDirectory, 'index.html')).catch(() => {
      throw new ConfigurationError('Build the web workspace before starting in production mode.');
    });
  }

  const database = await connectDatabase(config);
  database.on('error', () => console.error(JSON.stringify({ event: 'database_error' })));
  const authRouter = await createAuthRouter(database, config).catch(async (error: unknown) => {
    await database.close();
    throw error;
  });
  const app = createApp({
    config,
    checkDatabase: () => isDatabaseReady(database),
    authRouter,
    ...(webDirectory ? { webDirectory } : {}),
  });
  const server = createServer(app);

  try {
    server.listen(config.PORT, config.HOST);
    await once(server, 'listening');
  } catch (error) {
    await database.close();
    throw error;
  }

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => server.closeAllConnections(), 5000);
    deadline.unref();
    server.close((error) => {
      clearTimeout(deadline);
      if (error) process.exitCode = 1;
      void database.close().catch(() => {
        console.error('The database connection could not be closed cleanly.');
        process.exitCode = 1;
      });
    });
  };

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  console.info(JSON.stringify({ event: 'listening', host: config.HOST, port: config.PORT }));
}

start().catch((error: unknown) => {
  console.error(
    error instanceof ConfigurationError
      ? error.message
      : 'OpsTrack startup failed. Check the MongoDB service and listener settings.',
  );
  process.exitCode = 1;
});
