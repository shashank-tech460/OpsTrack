import { Router } from 'express';
import mongoose from 'mongoose';
import { serviceNameBodySchema } from '@opstrack/contracts';
import { authenticatedUser } from '../auth/guards.js';
import { HttpError, resourceId, resourceNotFound, validateInput } from '../http.js';
import type { CoreGuards } from '../request-guards.js';
import { serviceDto, serviceName } from './model.js';
import type { Services } from './model.js';

function reportNameConflict(error: unknown): never {
  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    throw new HttpError({
      status: 409,
      code: 'SERVICE_NAME_EXISTS',
      message: 'A service with this name already exists.',
    });
  }
  throw error;
}

export function createServiceRouter(services: Services, guards: CoreGuards) {
  const router = Router();

  router.get('/', ...guards.read, async (_request, response) => {
    const catalog = await services.find().sort({ nameKey: 1, _id: 1 }).lean().exec();
    response.json({ data: catalog.map(serviceDto) });
  });

  router.post('/', ...guards.adminJson, async (request, response) => {
    const { name } = validateInput(serviceNameBodySchema, request.body, 'body');
    const service = await services
      .create({
        ...serviceName(name),
        createdBy: new mongoose.Types.ObjectId(authenticatedUser(request).id),
      })
      .catch(reportNameConflict);
    response.status(201).json({ data: serviceDto(service) });
  });

  router.patch('/:id', ...guards.adminJson, async (request, response) => {
    const id = resourceId(request.params.id);
    const { name } = validateInput(serviceNameBodySchema, request.body, 'body');
    const service = await services
      .findOneAndUpdate(
        { _id: id },
        { $set: serviceName(name) },
        { returnDocument: 'after', runValidators: true },
      )
      .lean()
      .exec()
      .catch(reportNameConflict);
    if (!service) throw resourceNotFound();
    response.json({ data: serviceDto(service) });
  });

  return router;
}
