import { Router } from 'express';
import type { Response } from 'express';
import { Types } from 'mongoose';
import {
  API_BASE_PATH,
  assignmentBodySchema,
  incidentCreateBodySchema,
  incidentEditBodySchema,
  incidentListQuerySchema,
  transitionBodySchema,
} from '@opstrack/contracts';
import type { ApiPage, IncidentSummary } from '@opstrack/contracts';
import { authenticatedUser } from '../auth/guards.js';
import type { Users } from '../auth/users.js';
import { resourceId, validateInput } from '../http.js';
import type { CoreGuards } from '../request-guards.js';
import type { Services } from '../services/model.js';
import { detailDto, lookupUsers, summaryDto } from './dto.js';
import type { Incident, Incidents } from './model.js';
import { assignmentChange, editChange, transitionChange } from './rules.js';
import {
  changeIncident,
  createIncident,
  incidentTag,
  listIncidents,
  readIncident,
  requireService,
} from './store.js';

export function createIncidentRouter(
  incidents: Incidents,
  services: Services,
  users: Users,
  guards: CoreGuards,
) {
  const router = Router();

  async function sendDetail(response: Response, incident: Incident) {
    const data = await detailDto(incident, users);
    response.set('ETag', incidentTag(incident)).json({ data });
  }

  router.get('/', ...guards.read, async (request, response) => {
    const query = validateInput(incidentListQuerySchema, request.query, 'query');
    const { rows, meta } = await listIncidents(incidents, query);
    const user = await lookupUsers(users, rows);
    const body: ApiPage<IncidentSummary> = { data: rows.map((row) => summaryDto(row, user)), meta };
    response.json(body);
  });

  router.post('/', ...guards.json, async (request, response) => {
    const input = validateInput(incidentCreateBodySchema, request.body, 'body');
    const actor = new Types.ObjectId(authenticatedUser(request).id);
    await requireService(services, input.serviceId);
    const incident = await createIncident(incidents, input, actor);
    response.status(201).location(`${API_BASE_PATH}/incidents/${incident._id.toHexString()}`);
    await sendDetail(response, incident);
  });

  router.get('/:id', ...guards.read, async (request, response) => {
    const incident = await readIncident(incidents, resourceId(request.params.id));
    await sendDetail(response, incident);
  });

  router.patch('/:id', ...guards.json, async (request, response) => {
    const id = resourceId(request.params.id);
    const input = validateInput(incidentEditBodySchema, request.body, 'body');
    const actor = new Types.ObjectId(authenticatedUser(request).id);
    const incident = await changeIncident(
      incidents,
      id,
      request.get('If-Match'),
      actor,
      async (current) => {
        const change = editChange(current, input);
        if (change.fields.serviceId) await requireService(services, change.fields.serviceId);
        return change;
      },
    );
    await sendDetail(response, incident);
  });

  router.post('/:id/assignment', ...guards.json, async (request, response) => {
    const id = resourceId(request.params.id);
    const input = validateInput(assignmentBodySchema, request.body, 'body');
    const user = authenticatedUser(request);
    const actor = new Types.ObjectId(user.id);
    const incident = await changeIncident(
      incidents,
      id,
      request.get('If-Match'),
      actor,
      (current) => assignmentChange(current, input, actor, user.role),
    );
    await sendDetail(response, incident);
  });

  router.post('/:id/transitions', ...guards.json, async (request, response) => {
    const id = resourceId(request.params.id);
    const input = validateInput(transitionBodySchema, request.body, 'body');
    const actor = new Types.ObjectId(authenticatedUser(request).id);
    const incident = await changeIncident(
      incidents,
      id,
      request.get('If-Match'),
      actor,
      (current, at) => transitionChange(current, input, actor, at),
    );
    await sendDetail(response, incident);
  });

  router.delete('/:id', ...guards.adminEmpty, async (request, response) => {
    const id = resourceId(request.params.id);
    const actor = new Types.ObjectId(authenticatedUser(request).id);
    await changeIncident(incidents, id, request.get('If-Match'), actor, (_current, at) => ({
      fields: { deletedAt: at, deletedBy: actor },
      event: { type: 'soft_deleted', detail: {} },
    }));
    response.status(204).end();
  });

  return router;
}
