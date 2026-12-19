import session from 'express-session';
import type { CookieOptions, SessionData } from 'express-session';
import mongoose from 'mongoose';
import type { Connection } from 'mongoose';
import { createHash, randomBytes } from 'node:crypto';
import type { AppConfig } from '../config.js';

export const sessionLifetimeMs = 8 * 60 * 60 * 1000;

declare module 'express-session' {
  interface SessionData {
    authentication?: {
      userId: string;
      csrfToken: string;
      createdAt: number;
      expiresAt: number;
    };
  }
}

type SessionRecord = {
  tokenDigest: string;
  userId: mongoose.Types.ObjectId;
  csrfToken: string;
  createdAt: Date;
  expiresAt: Date;
};

function digestSessionId(id: string): string {
  return createHash('sha256').update(id).digest('hex');
}

type SessionCollection = mongoose.mongo.Collection<SessionRecord>;

class MongoSessionStore extends session.Store {
  private readonly writes = new WeakMap<SessionData, Promise<unknown>>();

  constructor(
    private readonly records: SessionCollection,
    private readonly cookie: CookieOptions,
  ) {
    super();
  }

  get(id: string, callback: (error: unknown, value?: SessionData | null) => void): void {
    void this.records
      .findOne({ tokenDigest: digestSessionId(id), expiresAt: { $gt: new Date() } })
      .then(
        (record) => {
          if (!record) {
            callback(null, null);
            return;
          }
          const cookie = Object.assign(new session.Cookie(), this.cookie, {
            expires: record.expiresAt,
          });
          callback(null, {
            cookie,
            authentication: {
              userId: record.userId.toHexString(),
              csrfToken: record.csrfToken,
              createdAt: record.createdAt.getTime(),
              expiresAt: record.expiresAt.getTime(),
            },
          });
        },
        (error: unknown) => callback(error),
      );
  }

  // Express can save the regenerated session again when sending the response.
  // Reuse the first write for that same session object without reviving deleted rows.
  set(id: string, value: SessionData, callback?: (error?: unknown) => void): void {
    const auth = value.authentication;
    if (!auth || auth.expiresAt <= Date.now()) {
      callback?.(new Error('Cannot persist a session without valid authentication.'));
      return;
    }

    let write = this.writes.get(value);
    if (!write) {
      write = this.records.insertOne({
        tokenDigest: digestSessionId(id),
        userId: new mongoose.Types.ObjectId(auth.userId),
        csrfToken: auth.csrfToken,
        createdAt: new Date(auth.createdAt),
        expiresAt: new Date(auth.expiresAt),
      });
      this.writes.set(value, write);
    }
    void write.then(
      () => callback?.(),
      (error: unknown) => callback?.(error),
    );
  }

  destroy(id: string, callback?: (error?: unknown) => void): void {
    void this.records.deleteOne({ tokenDigest: digestSessionId(id) }).then(
      () => callback?.(),
      (error: unknown) => callback?.(error),
    );
  }
}

export async function configureSessions(
  connection: Connection,
  config: Pick<AppConfig, 'NODE_ENV' | 'SESSION_SECRET'>,
) {
  if (!connection.db) throw new Error('MongoDB connection required for sessions.');
  const records = connection.db.collection<SessionRecord>('sessions');
  await records.createIndexes([
    { key: { tokenDigest: 1 }, unique: true },
    { key: { userId: 1 } },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
  ]);

  const secure = config.NODE_ENV === 'production';
  const name = secure ? '__Host-opstrack_sid' : 'opstrack_sid';
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax', secure } as const;

  return {
    name,
    cookie,
    middleware: session({
      name,
      secret: config.SESSION_SECRET,
      genid: () => randomBytes(32).toString('base64url'),
      store: new MongoSessionStore(records, cookie),
      cookie: { ...cookie, maxAge: sessionLifetimeMs },
      resave: false,
      saveUninitialized: false,
      rolling: false,
    }),
  };
}
