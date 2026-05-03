/**
 * Simple Vercel Serverless Function
 * Uses proper Fastify + Vercel pattern
 */

import { waitUntil } from '@vercel/functions';
import { server, setupServer } from '../dist/src/server.js';
import { createLogger } from '../dist/src/shared/utils/logging.js';
import { startLangfuseTelemetry, flushLangfuseTelemetry } from '../dist/src/infrastructure/langfuse/telemetry.js';
import { openai } from '../dist/src/agents/core/openai.js';
const logger = createLogger('Serverless:API');

let serverInitialized = false;
let telemetryInitialized = false;

export default async function handler(req, res) {
  try {
    if (!telemetryInitialized) {
      telemetryInitialized = Boolean(startLangfuseTelemetry());
    }

    if (!serverInitialized) {
      await setupServer();
      serverInitialized = true;
    }

    if (req.method === 'GET' && (req.url === '/favicon.ico' || req.url?.startsWith('/favicon.ico?'))) {
      res.status(204).end();
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.status(200).end();
      return;
    }

    if (!server.server) {
      throw new Error('Server not properly initialized');
    }

    await server.ready();
    server.server.emit('request', req, res);

  } catch (error) {
    logger.error('Handler error', error);
    res.status(500).json({
      error: 'Internal Server Error',
      timestamp: new Date().toISOString()
    });
  } finally {
    if (telemetryInitialized) {
      const flushTasks = Promise.allSettled([
        flushLangfuseTelemetry(),
        openai?.flushAsync?.() ?? Promise.resolve(),
      ]);

      try {
        waitUntil(flushTasks);
      } catch {
        flushTasks.catch(() => undefined);
      }
    }
  }
} 
