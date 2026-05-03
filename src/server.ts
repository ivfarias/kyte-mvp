import 'dotenv/config';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WhatsAppRoutes } from './presentation/web/routes/WhatsAppRoutes.js';
import { WhatsAppController } from './presentation/web/controllers/WhatsAppController.js';
import { WhatsAppService } from './infrastructure/persistence/services/WhatsAppService.js';
import { UserProfileService } from './infrastructure/persistence/services/UserProfileService.js';
import { PostInactivityMemoryCron } from './infrastructure/cron/PostInactivityMemoryCron.js';
import { registerKaiRoutes } from './presentation/web/routes/KaiRoutes.js';
import { serverLogger } from './shared/utils/logging.js';
import { mapErrorFastify } from './shared/errors/errors.js';
import { sanitizeError } from './shared/errors/errorSanitizer.js';
import { config } from './shared/config/config.js';
import { validateRequiredEnvVars } from './shared/config/validation.js';
import { startLangfuseTelemetry, shutdownLangfuseTelemetry } from './infrastructure/langfuse/telemetry.js';
import { buildPortfolioTools } from './tools/portfolio/index.js';
import { validateToolSchemas } from './tools/validation/schemaValidator.js';
import { ZodError } from 'zod';
import { handleHeartbeatTick } from './presentation/api/heartbeat/tick.js';
import { timingSafeBearerMatch } from './shared/utils/timingSafeAuth.js';

export const WHATSAPP_WEBHOOK_PATH = '/api/v2/webhook';

const server = Fastify({
  logger: true,
  bodyLimit: 1048576 // 1MB limit
});

export { server };

let serverInstance: typeof server | null = null;

type ToolLike = {
  name?: string;
  parameters?: unknown;
};

export function collectRegisteredToolSchemas(tools: ToolLike[]): Array<{ name: string; schema: unknown }> {
  const collected: Array<{ name: string; schema: unknown }> = [];
  const seen = new Set<string>();

  for (const tool of tools) {
    const name = typeof tool?.name === 'string' ? tool.name : '';
    const schema = (tool as any)?.parameters;
    const isObjectSchema = Boolean(schema && typeof schema === 'object' && !Array.isArray(schema));
    if (!name || !isObjectSchema || seen.has(name)) continue;
    seen.add(name);
    collected.push({ name, schema });
  }

  return collected;
}

export function validateRegisteredToolSchemasOnStartup(tools?: ToolLike[]): void {
  const registeredTools = tools ?? [
    ...buildPortfolioTools(),
  ];
  const schemas = collectRegisteredToolSchemas(registeredTools);
  const toolValidationResult = validateToolSchemas(schemas);

  if (!toolValidationResult.allValid) {
    const errors = toolValidationResult.results
      .filter((result) => !result.valid)
      .flatMap((result) => result.issues);
    throw new Error(`Tool schema validation failed: ${errors.join(', ')}`);
  }
}

/**
 * Initialize MongoDB connection and services
 */
async function initializeServices(): Promise<{
  userProfileService: UserProfileService;
  whatsAppService: WhatsAppService;
  whatsAppController: WhatsAppController;
  postInactivityMemoryCron: PostInactivityMemoryCron;
}> {
  const userProfileService = new UserProfileService();

  const whatsAppService = new WhatsAppService(userProfileService);
  const whatsAppController = new WhatsAppController(whatsAppService);
  const postInactivityMemoryCron = new PostInactivityMemoryCron(userProfileService);

  return {
    userProfileService,
    whatsAppService,
    whatsAppController,
    postInactivityMemoryCron,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Register security headers
server.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false, // COEP unnecessary for pure API server
  hsts: {
    maxAge: 31536000, // 1 year
    includeSubDomains: true,
    preload: true,
  },
});

// Register rate limiting
server.register(rateLimit, {
  max: 100, // requests
  timeWindow: '15 minutes',
  cache: 10000,
  allowList: ['127.0.0.1'],
});

const staticRoot = path.join(__dirname, '../public');
if (fs.existsSync(staticRoot)) {
  server.register(fastifyStatic, {
    root: staticRoot,
    prefix: '/'
  });
} else {
  serverLogger.info('Static public directory missing; skipping static file registration', {
    staticRoot,
  });
}

server.setErrorHandler((error, request, reply) => {
  // Log full error internally with context
  const normalizedError = error instanceof Error ? error : undefined;
  serverLogger.error('Request error', normalizedError, {
    errorMessage: normalizedError ? normalizedError.message : String(error),
    stack: normalizedError?.stack,
    path: request.url,
    method: request.method,
  });

  // Handle Zod validation errors
  if (error instanceof ZodError || Array.isArray((error as any)?.issues)) {
    return reply.status(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: (error as unknown as ZodError).issues ?? [],
      },
    });
  }

  // Try application-specific error handling first
  try {
    return mapErrorFastify(reply, error);
  } catch (e) {
    // Fallback to sanitized error response
    const sanitized = sanitizeError(e);
    return reply.status(500).send({
      error: {
        code: sanitized.code,
        message: sanitized.message,
      },
    });
  }
});

server.get('/health', async () => {
  return {
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '2.0.0',
    architecture: 'portfolio-manager'
  };
});

server.get('/health/ready', async () => {
  return {
    status: 'ready',
    timestamp: new Date().toISOString(),
    checks: {
      server: true,
    },
  };
});

function buildIndexPayload(includeAgents = false) {
  const base = {
    name: 'Kai - Kyte Business Assistant',
    version: '2.0.0',
    description: 'WhatsApp business assistant providing strategic orchestration and specialized domain expertise',
    status: 'active' as const,
    architecture: 'portfolio-manager',
    endpoints: {
      health: '/health',
      whatsapp: WHATSAPP_WEBHOOK_PATH,
      kai: '/kai',
      register_identity: '/kai/register-identity',
      validate_phone: '/kai/validate-phone',
      create_session: '/create-conversation-session',
    },
  };

  if (!includeAgents) return base;

  return {
    ...base,
    agents: [
      'Kai (Portfolio Agent)',
      'Finance Agent',
      'Operations Agent',
      'Retail Agent',
      'Digital Agent',
    ],
  };
}

server.get('/', async () => buildIndexPayload(true));

server.get('/api/index', async () => buildIndexPayload());

server.get('/favicon.ico', async (_request, reply) => {
  return reply.sendFile('favicon.ico');
});

let routesRegistered = false;
let langfuseHooksRegistered = false;

async function gracefulShutdown(signal: string) {
  serverLogger.info(`Received ${signal}, starting graceful shutdown...`);

  try {
    // Close Fastify server (stop accepting new requests)
    if (serverInstance) {
      await serverInstance.close();
      serverLogger.info('✓ Fastify server closed');
    }

    // Shutdown Langfuse
    await shutdownLangfuseTelemetry();
    serverLogger.info('✓ Langfuse telemetry shutdown');

    serverLogger.info('✓ Graceful shutdown complete');
    process.exit(0);
  } catch (error) {
    serverLogger.error('Error during shutdown', error as Error);
    process.exit(1);
  }
}

function ensureLangfuseShutdownHooks() {
  if (langfuseHooksRegistered || !config.langfuse.enabled) return;
  langfuseHooksRegistered = true;
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
  
  // Handle uncaught errors
  process.on('unhandledRejection', handleUnhandledRejection);
}

export function handleUnhandledRejection(reason: unknown, promise: Promise<unknown>): void {
  if (process.env.NODE_ENV !== 'test') {
    serverLogger.error('Unhandled Rejection - NOT shutting down', new Error(String(reason)), { reason, promise });
  }
}

async function initTracing() {
  try {
    if (!config.tracingEnabled) return;
    const mod: any = await import('@openai/agents-openai');
    if (typeof mod.setDefaultOpenAITracingExporter === 'function') {
      mod.setDefaultOpenAITracingExporter();
      serverLogger.info('Agents tracing exporter enabled');
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    serverLogger.warn('Failed to initialize agents tracing exporter', {
      errorMessage: message,
    });
  }
}

export async function setupServer() {
  try {
    // Validate configuration at boot
    validateRequiredEnvVars();
    validateRegisteredToolSchemasOnStartup();
    
    await initTracing();
    const {
      userProfileService,
      whatsAppController,
      postInactivityMemoryCron,
    } = await initializeServices();

    if (!routesRegistered) {
      server.register(async (fastify) => {
        await WhatsAppRoutes(fastify, whatsAppController);
      }, { prefix: '/api/v2' });

      // Register Kai routes (no prefix - canonical paths)
      registerKaiRoutes(server, {
        userProfileService,
      });

      server.get('/api/v2/cron/post-inactivity-memory', async (request, reply) => {
        const bearerHeader = String(request.headers.authorization ?? '').trim();
        const expectedSecret = config.cron.secret;

        if (!timingSafeBearerMatch(bearerHeader, expectedSecret)) {
          return reply.status(401).send({
            error: 'UNAUTHORIZED_CRON',
          });
        }

        const startedAt = Date.now();
        const summary = await postInactivityMemoryCron.run(new Date());
        return reply.send({
          ok: true,
          summary,
          durationMs: Date.now() - startedAt,
        });
      });
      server.get('/api/heartbeat/tick', handleHeartbeatTick);

      routesRegistered = true;
    }

    serverInstance = server;

    serverLogger.systemHealth('Kyte Business Assistant server setup complete', {
      operation: 'serverSetup',
      architecture: 'Business Assistant Ready'
    });

    return server;
  } catch (err) {
    serverLogger.error('Error setting up server', err as Error, {
      operation: 'serverSetup'
    });
    throw err;
  }
}

const start = async () => {
  try {
    startLangfuseTelemetry();
    ensureLangfuseShutdownHooks();

    await setupServer();

    const port = config.port;
    const host = config.host;

    await server.listen({ port, host });
    serverLogger.systemHealth('Server started successfully', {
      operation: 'serverStart',
      url: `http://${host}:${port}`,
      port,
      host
    });
  } catch (err) {
    serverLogger.error('Error starting server', err as Error, {
      operation: 'serverStart'
    });
    process.exit(1);
  }
};

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  start();
}
