import { z } from 'zod';
import { createLogger } from '../utils/logging.js';

const logger = createLogger('ConfigValidation');

export class ConfigValidationError extends Error {
  constructor(
    message: string,
    public readonly errors?: z.ZodError
  ) {
    super(message);
    this.name = 'ConfigValidationError';
  }
}

export function validateRequiredEnvVars(): void {
  const env = process.env.NODE_ENV || 'development';
  
  const requiredEnvSchema = z.object({
    MONGODB_CONNECTION_STRING: z.string()
      .min(1, 'MONGODB_CONNECTION_STRING cannot be empty')
      .refine(
        (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
        'MONGODB_CONNECTION_STRING must be a valid MongoDB connection string (mongodb:// or mongodb+srv://)'
      ),

    OPENAI_API_KEY: z.string()
      .min(20, 'OPENAI_API_KEY must be at least 20 characters'),

    WHATSAPP_PHONE_NUMBER_ID: z.string()
      .min(1, 'WHATSAPP_PHONE_NUMBER_ID cannot be empty'),
    WHATSAPP_ACCESS_TOKEN: z.string()
      .min(20, 'WHATSAPP_ACCESS_TOKEN must be at least 20 characters'),
  });

  const result = requiredEnvSchema.safeParse(process.env);

  if (!result.success) {
    const missingVars = result.error.issues
      .map((err: z.ZodIssue) => `  - ${err.path.join('.')}: ${err.message}`)
      .join('\n');

    throw new ConfigValidationError(
      `Missing or invalid required environment variables:\n${missingVars}\n\n` +
      `Please check your .env file. See .env.example for reference.`,
      result.error
    );
  }

  // Additional validation: Block localhost MongoDB in production
  if (env === 'production') {
    const mongoUri = process.env.MONGODB_CONNECTION_STRING || '';
    if (mongoUri.includes('localhost') || mongoUri.includes('127.0.0.1')) {
      throw new ConfigValidationError(
        'Cannot use localhost MongoDB connection in production environment. ' +
        'Please configure a remote MongoDB instance (e.g., MongoDB Atlas).'
      );
    }
  }

  logger.info('✓ Required environment variables validated');
}
