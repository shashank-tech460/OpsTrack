import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const mongoUri = 'mongodb://127.0.0.1:27017';
const development = {
  MONGODB_URI: mongoUri,
  MONGODB_DB_NAME: 'opstrack_dev',
  SESSION_SECRET: randomBytes(32).toString('base64url'),
};

describe('environment validation', () => {
  it('validates the localhost defaults and separates the database name from the URI', () => {
    expect(loadConfig(development)).toMatchObject({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 4000,
      APP_ORIGIN: 'http://127.0.0.1:5173',
      MONGODB_DB_NAME: 'opstrack_dev',
    });
  });

  it('rejects invalid config without including input values', () => {
    expect(() => loadConfig({ ...development, MONGODB_URI: 'private-value', PORT: '0' })).toThrow(
      'Invalid environment configuration for PORT, MONGODB_URI.',
    );
  });

  it('rejects an exposed development listener and a URL with a path', () => {
    expect(() =>
      loadConfig({ ...development, HOST: '0.0.0.0', APP_ORIGIN: 'http://127.0.0.1:5173/home' }),
    ).toThrow(/APP_ORIGIN, HOST/);
  });

  it('requires an HTTPS production origin and rejects the development database in production', () => {
    expect(() =>
      loadConfig({ ...development, NODE_ENV: 'production', TRUSTED_PROXY_IP: '127.0.0.1' }),
    ).toThrow(/APP_ORIGIN, MONGODB_DB_NAME/);
    expect(
      loadConfig({
        ...development,
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://opstrack.example',
        MONGODB_DB_NAME: 'opstrack',
        TRUSTED_PROXY_IP: '127.0.0.1',
      }).NODE_ENV,
    ).toBe('production');
  });

  it('rejects test config pointing to a named or remote database', () => {
    expect(() =>
      loadConfig({
        ...development,
        NODE_ENV: 'test',
        MONGODB_URI: 'mongodb://database.example:27017/opstrack_dev',
      }),
    ).toThrow(/MONGODB_DB_NAME, MONGODB_URI/);
  });

  it('requires a canonical session secret and keeps its contents out of errors', () => {
    const invalidSecret = Buffer.alloc(32).toString('base64url');
    expect(() => loadConfig({ ...development, SESSION_SECRET: undefined })).toThrow(
      'Invalid environment configuration for SESSION_SECRET.',
    );
    expect(() => loadConfig({ ...development, SESSION_SECRET: invalidSecret })).toThrow(
      'Invalid environment configuration for SESSION_SECRET.',
    );
  });

  it('trusts a reverse proxy only when an exact IP is configured for production', () => {
    expect(() => loadConfig({ ...development, TRUSTED_PROXY_IP: '127.0.0.1' })).toThrow(
      /TRUSTED_PROXY_IP/,
    );
    expect(() =>
      loadConfig({
        ...development,
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://opstrack.example',
        MONGODB_DB_NAME: 'opstrack',
      }),
    ).toThrow(/TRUSTED_PROXY_IP/);
  });
});
