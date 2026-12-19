import express from 'express';
import type { Router } from 'express';
import helmet from 'helmet';
import type { Connection } from 'mongoose';
import { extname, join, resolve } from 'node:path';
import { API_BASE_PATH } from '@opstrack/contracts';
import type { ApiSuccess, Health } from '@opstrack/contracts';
import type { AppConfig } from './config.js';
import { createAuthentication } from './auth/router.js';
import { createDashboardRouter } from './dashboard/router.js';
import { incidentModel } from './incidents/model.js';
import { createIncidentRouter } from './incidents/router.js';
import { coreRequestGuards, defaultRequestGuards } from './request-guards.js';
import { serviceModel } from './services/model.js';
import { createServiceRouter } from './services/router.js';
import { databaseUnavailable, handleErrors, requestContext, writeError } from './http.js';
import type { Logger } from './http.js';

type AppOptions = {
  config: Pick<AppConfig, 'NODE_ENV' | 'APP_ORIGIN' | 'TRUSTED_PROXY_IP'>;
  checkDatabase: () => Promise<boolean>;
  authRouter?: Router;
  servicesRouter?: Router;
  incidentsRouter?: Router;
  dashboardRouter?: Router;
  logger?: Logger;
  webDirectory?: string;
};

const healthy: ApiSuccess<Health> = { data: { status: 'ok' } };

export async function initializeApiRoutes(
  connection: Connection,
  config: Pick<AppConfig, 'NODE_ENV' | 'APP_ORIGIN' | 'SESSION_SECRET'>,
) {
  const auth = await createAuthentication(connection, config);
  const services = serviceModel(connection);
  const incidents = incidentModel(connection);
  await services.createIndexes();
  await incidents.createIndexes();
  const guards = coreRequestGuards(auth.protect, config.APP_ORIGIN);
  return {
    authRouter: auth.router,
    servicesRouter: createServiceRouter(services, guards),
    incidentsRouter: createIncidentRouter(incidents, services, auth.users, guards),
    dashboardRouter: createDashboardRouter(incidents, guards),
  };
}

export function createApp({
  config,
  checkDatabase,
  authRouter,
  servicesRouter,
  incidentsRouter,
  dashboardRouter,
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

  app.use('/api', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  if (servicesRouter) app.use(API_BASE_PATH + '/services', servicesRouter);
  if (incidentsRouter) app.use(API_BASE_PATH + '/incidents', incidentsRouter);
  if (dashboardRouter) app.use(API_BASE_PATH + '/dashboard', dashboardRouter);
  app.use('/api', defaultRequestGuards(config.APP_ORIGIN));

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
