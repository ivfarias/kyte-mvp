import {
  enforceUserIdConsistency,
  removeEmptyFields,
} from '../../shared/utils/contextCleaner.js';
import { createLogger } from '../../shared/utils/logging.js';

const logger = createLogger('contextBuilder');

export function buildAgentContext<T extends Record<string, unknown>>(rawContext: T): Partial<T> {
  try {
    // Runtime context must preserve distinct sibling fields and service references.
    const cleaned = enforceUserIdConsistency(removeEmptyFields(rawContext) as T);

    const contextSize = JSON.stringify(cleaned).length;
    logger.debug(`Built agent context: ${contextSize} bytes`);

    if (contextSize > 50000) {
      logger.warn(`Large context detected: ${contextSize} bytes`);
    }

    return cleaned;
  } catch (error) {
    logger.error(`Failed to build agent context: ${error}`);
    throw error;
  }
}
