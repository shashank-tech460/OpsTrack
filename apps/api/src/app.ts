import express from 'express';
import type { Router } from 'express';
import helmet from 'helmet';
import { extname, join, resolve } from 'node:path';
import { API_BASE_PATH } from '@opstrack/contracts';
import type { ApiSuccess, Health } from '@opstrack/contracts';
import type { AppConfig } from './config.js';
import {
  databaseUnavailable,
  handleErrors,
  HttpError,
  requestContext,
  writeError,
} from './http.js';
import type { Logger } from './http.js';

type AppOptions = {
  config: Pick<AppConfig, 'NODE_ENV' | 'APP_ORIGIN' | 'TRUSTED_PROXY_IP'>;
  checkDatabase: () => Promise<boolean>;
  authRouter?: Router;
  logger?: Logger;
  webDirectory?: string;
};

const healthy: ApiSuccess<Health> = { data: { status: 'ok' } };
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createApp({
  config,
  checkDatabase,
  authRouter,
  logger = console,
  webDirectory,
}: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  const production = config.NODE_ENV === 'production';
  const proxy = config.TRUSTED_PROXY_IP;
  if (production && proxy) {
    app.set(
      'trust proxy',
      (address: string, hop: number) =>
        hop === 0 && (address === proxy || address === '::ffff:' + proxy),
    );
  }
  app.use(requestContext(logger));
  app.use(
    helmet({
      strictTransportSecurity: production,
      contentSecurityPolicy: production
        ? { directives: { styleSrc: ["'self'"], frameAncestors: ["'none'"] } }
        : false,
    }),
  );

  const api = express.Router();
  api.use((request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!safeMethods.has(request.method) && request.get('Origin') !== config.APP_ORIGIN) {
      next(
        new HttpError({
          status: 403,
          code: 'ORIGIN_DENIED',
          message: 'The request origin is not allowed.',
        }),
      );
      return;
    }

    const length = request.get('Content-Length');
    const hasBody =
      (length !== undefined && length !== '0') || Boolean(request.get('Transfer-Encoding'));
    if (hasBody && !request.is('application/json')) {
      next(
        new HttpError({
          status: 415,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Use an application/json request body.',
        }),
      );
      return;
    }
    next();
  });
  api.use(express.json({ limit: '32kb', inflate: false }));
  app.use('/api', api);

  const v1 = express.Router();
  v1.get('/health/live', (_request, response) => {
    response.json(healthy);
  });
  v1.get('/health/ready', async (_request, response) => {
    if (!(await checkDatabase())) throw databaseUnavailable();
    response.json(healthy);
  });
  if (authRouter) v1.use('/auth', authRouter);
  app.use(API_BASE_PATH, v1);
  app.use('/api', (_request, response) => {
    writeError(response, {
      status: 404,
      code: 'NOT_FOUND',
      message: 'The API route was not found.',
    });
  });

  if (webDirectory) {
    const directory = resolve(webDirectory);
    app.use(express.static(directory, { index: false }));
    app.get('/{*path}', (request, response, next) => {
      if (extname(request.path) || !request.accepts('html')) {
        next();
        return;
      }
      response.sendFile(join(directory, 'index.html'), { cacheControl: false });
    });
  }

  app.use((_request, response) => {
    writeError(response, {
      status: 404,
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
    });
  });
  app.use(handleErrors(logger));

  return app;
}
