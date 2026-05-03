// Vitest setup file - loads .env before any tests run
import { config } from 'dotenv';
import { resolve } from 'path';

// Load .env file before any modules that depend on it
config({ path: resolve(process.cwd(), '.env') });
