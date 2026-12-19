import { dashboardQuerySchema } from '@opstrack/contracts';
import type { ApiSuccess, Dashboard } from '@opstrack/contracts';
import { Router } from 'express';
import type { Response } from 'express';
import { validateInput } from '../http.js';
import type { Incidents } from '../incidents/model.js';
import type { CoreGuards } from '../request-guards.js';
import { readDashboard } from './metrics.js';

type DashboardLocals = { asOf: Date };

export function createDashboardRouter(incidents: Incidents, guards: CoreGuards) {
  const router = Router();

  router.get(
    '/',
    (_request, response: Response<unknown, DashboardLocals>, next) => {
      response.locals.asOf = new Date();
      next();
    },
    ...guards.read,
    async (request, response: Response<ApiSuccess<Dashboard>, DashboardLocals>) => {
      validateInput(dashboardQuerySchema, request.query, 'query');
      response.json({ data: await readDashboard(incidents, response.locals.asOf) });
    },
  );

  return router;
}
