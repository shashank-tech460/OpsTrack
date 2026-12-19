import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Connection } from 'mongoose';
import { loginBodySchema } from '@opstrack/contracts';
import type { ApiSuccess, AuthContext } from '@opstrack/contracts';
import type { AppConfig } from '../config.js';
import { HttpError, writeError } from '../http.js';
import { hashPassword, verifyPassword } from '../password.js';
import {
  authenticatedUser,
  csrfRejected,
  findSessionUser,
  requireAuthenticated,
  requireCsrf,
  requireUserDatabase,
} from './guards.js';
import { configureSessions, sessionLifetimeMs } from './sessions.js';
import { publicUser, userModel } from './users.js';

type AuthConfig = Pick<AppConfig, 'NODE_ENV' | 'SESSION_SECRET'>;

function context(request: Request): ApiSuccess<AuthContext> {
  const user = authenticatedUser(request);
  const auth = request.session.authentication;
  if (!auth) throw new Error('An authenticated request has no session metadata.');
  return {
    data: { user, csrfToken: auth.csrfToken, expiresAt: new Date(auth.expiresAt).toISOString() },
  };
}

function sessionOperation(operation: (done: (error?: unknown) => void) => void): Promise<void> {
  return new Promise((resolve, reject) =>
    operation((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    }),
  );
}

const throttled = { status: 429, code: 'LOGIN_THROTTLED', message: 'Try signing in again later.' };

export async function createAuthentication(connection: Connection, config: AuthConfig) {
  const users = userModel(connection);
  await users.createIndexes();
  const sessions = await configureSessions(connection, config);
  const dummyHash = await hashPassword(randomBytes(32).toString('base64url'));
  let passwordChecks = 0;

  const router = Router();
  const requireUser = requireAuthenticated(users);
  const loginLimit = rateLimit({
    limit: 10,
    windowMs: 15 * 60 * 1000,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: { xForwardedForHeader: false, forwardedHeader: false },
    handler: (_request, response) => writeError(response, throttled),
  });

  const secureTransport: RequestHandler = (request, _response, next) => {
    if (config.NODE_ENV === 'production' && !request.secure) {
      throw new HttpError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Use HTTPS for authentication.',
      });
    }
    next();
  };
  const protect = [secureTransport, sessions.middleware, requireUser];

  router.post(
    '/login',
    secureTransport,
    loginLimit,
    sessions.middleware,
    async (request, response) => {
      if (request.get('X-OpsTrack-Intent') !== 'login') throw csrfRejected();
      if (!request.is('application/json')) {
        throw new HttpError({
          status: 415,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Use an application/json request body.',
        });
      }
      const login = loginBodySchema.safeParse(request.body);
      if (!login.success) {
        throw new HttpError({
          status: 422,
          code: 'VALIDATION_FAILED',
          message: 'Provide a valid email and password.',
        });
      }
      if (await findSessionUser(request, users)) {
        throw new HttpError({
          status: 409,
          code: 'ALREADY_AUTHENTICATED',
          message: 'You are already signed in.',
        });
      }
      if (passwordChecks >= 2) {
        response.setHeader('Retry-After', '1');
        throw new HttpError(throttled);
      }

      passwordChecks++;
      try {
        requireUserDatabase(users);
        const user = await users
          .findOne({ email: login.data.email, active: true })
          .select('+passwordHash')
          .lean()
          .exec();
        const valid = await verifyPassword(user?.passwordHash ?? dummyHash, login.data.password);
        if (!valid || !user) {
          throw new HttpError({
            status: 401,
            code: 'INVALID_CREDENTIALS',
            message: 'Email or password is incorrect.',
          });
        }
        request.authUser = publicUser(user);
      } finally {
        passwordChecks--;
      }

      await sessionOperation((done) => request.session.regenerate(done));
      const createdAt = Date.now();
      request.session.authentication = {
        userId: authenticatedUser(request).id,
        csrfToken: randomBytes(32).toString('base64url'),
        createdAt,
        expiresAt: createdAt + sessionLifetimeMs,
      };

      try {
        await sessionOperation((done) => request.session.save(done));
      } catch (error) {
        await sessionOperation((done) => request.session.destroy(done)).catch(() => undefined);
        throw error;
      }
      response.json(context(request));
    },
  );

  router.get('/me', ...protect, (request, response) => {
    response.json(context(request));
  });

  router.post('/logout', ...protect, requireCsrf, async (request, response) => {
    await sessionOperation((done) => request.session.destroy(done));
    response.clearCookie(sessions.name, sessions.cookie).status(204).end();
  });

  return { router, users, protect };
}

export async function createAuthRouter(connection: Connection, config: AuthConfig) {
  return (await createAuthentication(connection, config)).router;
}
