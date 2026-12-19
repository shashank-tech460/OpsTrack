import { json } from 'express';
import type { Request, RequestHandler } from 'express';
import { requireCsrf, requireRole } from './auth/guards.js';
import { HttpError } from './http.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const jsonOptions = { limit: '32kb', inflate: false };
const parseJson = json(jsonOptions);
const parseCoreJson = json({ ...jsonOptions, strict: false });

function hasBody(request: Request): boolean {
  const length = request.get('Content-Length');
  return (length !== undefined && length !== '0') || Boolean(request.get('Transfer-Encoding'));
}

export function requireOrigin(origin: string): RequestHandler {
  return (request, _response, next) => {
    if (!safeMethods.has(request.method) && request.get('Origin') !== origin) {
      throw new HttpError({
        status: 403,
        code: 'ORIGIN_DENIED',
        message: 'The request origin is not allowed.',
      });
    }
    next();
  };
}

function requireJson(required: boolean): RequestHandler {
  return (request, _response, next) => {
    if ((required || hasBody(request)) && !request.is('application/json')) {
      throw new HttpError({
        status: 415,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Use an application/json request body.',
      });
    }
    next();
  };
}

export function defaultRequestGuards(origin: string): RequestHandler[] {
  return [requireOrigin(origin), requireJson(false), parseJson];
}

const rejectBody: RequestHandler = (request, _response, next) => {
  if (hasBody(request)) {
    throw new HttpError({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'This request does not accept a body.',
      fields: { body: ['Omit the request body.'] },
    });
  }
  next();
};

export function coreRequestGuards(read: RequestHandler[], origin: string) {
  const mutate = [...read, requireOrigin(origin), requireCsrf];
  const admin = [...mutate, requireRole('admin')];
  const jsonBody = [requireJson(true), parseCoreJson];
  return {
    read,
    json: [...mutate, ...jsonBody],
    adminJson: [...admin, ...jsonBody],
    adminEmpty: [...admin, rejectBody],
  };
}

export type CoreGuards = ReturnType<typeof coreRequestGuards>;
