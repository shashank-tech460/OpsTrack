import { apiErrorSchema, apiSuccessSchema, healthSchema } from '@opstrack/contracts';
import supertest from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';

const origin = 'http://127.0.0.1:5173';

function setup(checkDatabase = async () => true) {
  const logger = {
    info: vi.fn<(message: string) => void>(),
    error: vi.fn<(message: string) => void>(),
  };
  const app = createApp({
    config: { NODE_ENV: 'test', APP_ORIGIN: origin },
    checkDatabase,
    logger,
  });
  return { client: supertest(app), logger };
}

describe('Express foundation', () => {
  it('serves liveness with a shared contract and never checks MongoDB for it', async () => {
    const checkDatabase = vi.fn(async () => true);
    const { client } = setup(checkDatabase);
    const response = await client.get('/api/v1/health/live').expect(200);
    expect(apiSuccessSchema(healthSchema).parse(response.body)).toEqual({ data: { status: 'ok' } });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(checkDatabase).not.toHaveBeenCalled();
  });

  it('returns a healthy readiness response when MongoDB answers', async () => {
    const { client } = setup();
    const response = await client.get('/api/v1/health/ready').expect(200);
    expect(response.body).toEqual({ data: { status: 'ok' } });
  });

  it('returns a standard 503 error while liveness continues to succeed', async () => {
    const { client } = setup(async () => false);
    const response = await client.get('/api/v1/health/ready').expect(503);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('DATABASE_UNAVAILABLE');
    await client.get('/api/v1/health/live').expect(200);
  });

  it('returns a standard 404 for unknown and unversioned API routes', async () => {
    const { client } = setup();
    for (const path of ['/api/v1/absent', '/api/other']) {
      const response = await client.get(path).expect(404);
      expect(apiErrorSchema.parse(response.body).error).toMatchObject({
        code: 'NOT_FOUND',
        requestId: response.headers['x-request-id'],
      });
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });

  it('generates its own request identifiers and omits query and authorization values from logs', async () => {
    const { client, logger } = setup();
    const response = await client
      .get('/api/v1/health/live?opaque=private-query')
      .set('X-Request-Id', 'untrusted-id')
      .set('Authorization', 'Bearer placeholder')
      .expect(200);
    expect(response.headers['x-request-id']).not.toBe('untrusted-id');
    const output = logger.info.mock.calls.flat().join('');
    expect(output).toContain('http_request');
    expect(output).not.toMatch(/private-query|placeholder|untrusted-id/);
  });

  it('rejects malformed JSON and oversized JSON with the standard error contract', async () => {
    const { client } = setup();
    const send = (body: string) =>
      client.post('/api/v1/example').set('Origin', origin).type('json').send(body);
    const malformed = await send('{ missing').expect(400);
    expect(apiErrorSchema.parse(malformed.body).error.code).toBe('INVALID_JSON');
    const oversized = await send(JSON.stringify({ value: 'a'.repeat(33_000) })).expect(413);
    expect(apiErrorSchema.parse(oversized.body).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects foreign origins and non-JSON request bodies', async () => {
    const { client } = setup();
    const invalidOrigin = await client
      .post('/api/v1/example')
      .set('Origin', 'https://other.example')
      .expect(403);
    expect(apiErrorSchema.parse(invalidOrigin.body).error.code).toBe('ORIGIN_DENIED');
    const plainText = await client
      .post('/api/v1/example')
      .set('Origin', origin)
      .type('text')
      .send('hello')
      .expect(415);
    expect(apiErrorSchema.parse(plainText.body).error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('hides internal errors in both the response and logs', async () => {
    const { client, logger } = setup(async () => {
      throw new Error('private database detail');
    });
    const response = await client.get('/api/v1/health/ready').expect(500);
    expect(apiErrorSchema.parse(response.body).error.code).toBe('INTERNAL_ERROR');
    expect(response.text).not.toContain('private database detail');
    expect(logger.error.mock.calls.flat().join('')).not.toContain('private database detail');
  });
});
