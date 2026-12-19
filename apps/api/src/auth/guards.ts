import { timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import mongoose from 'mongoose';
import type { AuthUser, UserRole } from '@opstrack/contracts';
import { databaseUnavailable, HttpError } from '../http.js';
import { publicUser } from './users.js';
import type { Users } from './users.js';

declare module 'express-serve-static-core' {
  interface Request {
    authUser?: AuthUser;
  }
}

function authRequired(): HttpError {
  return new HttpError({ status: 401, code: 'AUTH_REQUIRED', message: 'Sign in to continue.' });
}

export function requireUserDatabase(users: Users): void {
  if (users.db.readyState !== mongoose.STATES.connected) throw databaseUnavailable();
}

export async function findSessionUser(request: Request, users: Users): Promise<AuthUser | null> {
  const auth = request.session?.authentication;
  if (!auth || auth.expiresAt <= Date.now()) return null;
  requireUserDatabase(users);
  const user = await users.findOne({ _id: auth.userId, active: true }).lean().exec();
  return user ? publicUser(user) : null;
}

export function authenticatedUser(request: Request): AuthUser {
  if (!request.authUser) throw authRequired();
  return request.authUser;
}

export function requireAuthenticated(users: Users): RequestHandler {
  return async (request, _response, next) => {
    const user = await findSessionUser(request, users);
    if (!user) throw authRequired();
    request.authUser = user;
    next();
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (request, _response, next) => {
    if (!roles.includes(authenticatedUser(request).role)) {
      throw new HttpError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'You do not have permission for this action.',
      });
    }
    next();
  };
}

export function csrfRejected(): HttpError {
  return new HttpError({
    status: 403,
    code: 'CSRF_REJECTED',
    message: 'The request security check failed.',
  });
}

export const requireCsrf: RequestHandler = (request, _response, next) => {
  const expected = request.session?.authentication?.csrfToken;
  const supplied = request.get('X-CSRF-Token');
  if (
    !expected ||
    !/^[A-Za-z0-9_-]{43}$/.test(expected) ||
    !supplied ||
    !/^[A-Za-z0-9_-]{43}$/.test(supplied) ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  ) {
    throw csrfRejected();
  }
  next();
};
