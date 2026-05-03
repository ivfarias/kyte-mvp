import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError, ZodIssue } from 'zod';

import { ZodError as ImportedZodError } from 'zod';

// Recreate a minimal error handler matching src/server.ts setErrorHandler logic
function createTestServer(): FastifyInstance {
  const app = Fastify();

  app.setErrorHandler((error, _request, reply) => {
    // Handle Zod validation errors — mirrors src/server.ts setErrorHandler
    if (error instanceof ZodError || Array.isArray((error as any)?.issues)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: (error as unknown as ZodError).issues ?? [],
        },
      });
    }

    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong',
      },
    });
  });

  app.get('/test-error', async (_req, _reply) => {
    throw errorToThrow;
  });

  return app;
}

let errorToThrow: any;

describe('server error handler: ZodError detection', () => {
  it('catches real ZodError instances', async () => {
    errorToThrow = new ImportedZodError([
      { code: 'custom', message: 'test', path: ['field'] } as ZodIssue,
    ]);
    const app = createTestServer();
    const res = await app.inject({ method: 'GET', url: '/test-error' });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('catches cross-boundary ZodErrors with array .issues', async () => {
    // Simulates a ZodError that lost its prototype chain
    errorToThrow = {
      issues: [{ code: 'custom', message: 'test', path: ['field'] }],
      message: 'Validation error',
      name: 'ZodError',
    };
    const app = createTestServer();
    const res = await app.inject({ method: 'GET', url: '/test-error' });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('does NOT catch objects with non-array truthy .issues (string)', async () => {
    // This is the D2 fix: a string .issues should NOT match ZodError branch
    errorToThrow = Object.assign(new Error('some error'), { issues: 'not-an-array' });
    const app = createTestServer();
    const res = await app.inject({ method: 'GET', url: '/test-error' });

    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({
      error: { code: 'INTERNAL_ERROR' },
    });
  });

  it('does NOT catch objects with non-array truthy .issues (number)', async () => {
    errorToThrow = Object.assign(new Error('some error'), { issues: 42 });
    const app = createTestServer();
    const res = await app.inject({ method: 'GET', url: '/test-error' });

    expect(res.statusCode).toBe(500);
  });
});
