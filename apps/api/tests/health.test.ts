import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { HealthResponseSchema } from '@xie-library/shared';

import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

describe('API health endpoint', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
    });

    app = await buildApp(env);
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns HTTP 200', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.statusCode).toBe(200);
  });

  it('returns a valid health response', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    const result = HealthResponseSchema.safeParse(response.json());

    expect(result.success).toBe(true);
  });

  it('returns the correct service name', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.json()).toMatchObject({
      status: 'ok',
      service: 'xie-library-api',
    });
  });

  it('includes security headers', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.headers['x-content-type-options']).toBe('nosniff');

    expect(response.headers['x-frame-options']).toBeDefined();

    expect(response.headers['content-security-policy']).toBeDefined();
  });

  it('prevents response caching', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('returns a standardized 404 response', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/nonexistent',
    });

    expect(response.statusCode).toBe(404);

    expect(response.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found',
      },
    });
  });

  it('enforces request rate limits', async () => {
    const isolatedApp = await buildApp(loadEnv({ NODE_ENV: 'test' }));

    try {
      for (let i = 0; i < 60; i++) {
        const response = await isolatedApp.inject({
          method: 'GET',
          url: '/api/health',
        });

        expect(response.statusCode).toBe(200);
      }

      const response = await isolatedApp.inject({
        method: 'GET',
        url: '/api/health',
      });

      expect(response.statusCode).toBe(429);
    } finally {
      await isolatedApp.close();
    }
  });
});
