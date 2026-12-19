import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import type { ApiErrorResponse } from '@opstrack/contracts';

export type Logger = Pick<Console, 'info' | 'error'>;

type ErrorDetails = { status: number; code: string; message: string };

export class HttpError extends Error {
  constructor(readonly details: ErrorDetails) {
    super(details.message);
  }
}

export function databaseUnavailable(): HttpError {
  return new HttpError({
    status: 503,
    code: 'DATABASE_UNAVAILABLE',
    message: 'The database is temporarily unavailable.',
  });
}

export function requestContext(logger: Logger): RequestHandler {
  return (request, response, next) => {
    const requestId = randomUUID();
    const began = performance.now();
    response.locals.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    response.once('finish', () => {
      logger.info(
        JSON.stringify({
          event: 'http_request',
          requestId,
          method: request.method,
          status: response.statusCode,
          durationMs: Math.round(performance.now() - began),
        }),
      );
    });
    next();
  };
}

export function writeError(response: Response, details: ErrorDetails): void {
  const body: ApiErrorResponse = {
    error: {
      code: details.code,
      message: details.message,
      requestId: String(response.locals.requestId),
    },
  };
  response.status(details.status).json(body);
}

const bodyErrors = new Map<string, ErrorDetails>([
  [
    'entity.parse.failed',
    { status: 400, code: 'INVALID_JSON', message: 'The request body is not valid JSON.' },
  ],
  [
    'request.aborted',
    { status: 400, code: 'INVALID_JSON', message: 'The JSON request was interrupted.' },
  ],
  [
    'request.size.invalid',
    { status: 400, code: 'INVALID_JSON', message: 'The request body length is invalid.' },
  ],
  [
    'entity.too.large',
    { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'The request body exceeds 32 KiB.' },
  ],
  [
    'encoding.unsupported',
    {
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'The request encoding is unsupported.',
    },
  ],
  [
    'charset.unsupported',
    {
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'The request character set is unsupported.',
    },
  ],
]);

export function handleErrors(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _request, response, _next) => {
    if (response.headersSent) {
      response.destroy();
      return;
    }

    if (error instanceof HttpError) {
      writeError(response, error.details);
      return;
    }

    if (
      error instanceof mongoose.mongo.MongoNetworkError ||
      error instanceof mongoose.mongo.MongoServerSelectionError ||
      error instanceof mongoose.mongo.MongoNotConnectedError ||
      error instanceof mongoose.mongo.MongoTopologyClosedError ||
      error instanceof mongoose.mongo.MongoOperationTimeoutError ||
      error instanceof mongoose.mongo.MongoClientClosedError ||
      error instanceof mongoose.mongo.MongoServerClosedError
    ) {
      writeError(response, databaseUnavailable().details);
      return;
    }

    if (error instanceof Error && 'type' in error && typeof error.type === 'string') {
      const details = bodyErrors.get(error.type);
      if (details) {
        writeError(response, details);
        return;
      }
    }

    logger.error(JSON.stringify({ event: 'http_error', requestId: response.locals.requestId }));
    writeError(response, {
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'The request could not be completed.',
    });
  };
}
