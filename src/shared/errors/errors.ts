import type { FastifyReply } from 'fastify';

export class HttpAppError extends Error {
  code: string;
  details?: unknown;
  status: number;
  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function mapErrorFastify(reply: FastifyReply, err: unknown) {
  if (err instanceof HttpAppError) {
    return reply.status(err.status).send({
      error: { code: err.code, message: err.message, details: err.details },
    });
  }
  return reply.status(500).send({
    error: { code: 'INTERNAL', message: err instanceof Error ? err.message : 'Internal server error' },
  });
}

