import { isValidWid, isValidAid } from '../types/identity/schemas.js';
import { IdentityError } from './errors.js';

function shouldPreserveNestedObject(value: Record<string, unknown>): boolean {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return true;

  return Object.entries(value).some(
    ([, v]) => typeof v === 'function'
  );
}

/**
 * Remove empty, null, and undefined fields from an object recursively
 */
export function removeEmptyFields<T extends Record<string, any>>(obj: T): Partial<T> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return obj;
  }

  return Object.entries(obj).reduce((acc, [key, value]) => {
    if (value === undefined || value === null || value === '') {
      return acc;
    }

    // Preserve class instances (they have methods on prototype)
    if (typeof value === 'object' && !Array.isArray(value)) {
      if (shouldPreserveNestedObject(value as Record<string, unknown>)) {
        // Keep service-like objects as-is so runtime references are preserved.
        acc[key] = value;
      } else {
        // Only clean plain objects
        const cleaned = removeEmptyFields(value);
        if (Object.keys(cleaned).length > 0) {
          acc[key] = cleaned;
        }
      }
    } else {
      acc[key] = value;
    }

    return acc;
  }, {} as any);
}

/**
 * Deduplicate context by removing duplicate data structures
 */
export function deduplicateContext<T extends Record<string, any>>(context: T): T {
  const seen = new Set<string>();
  const cleaned: any = {};

  for (const [key, value] of Object.entries(context)) {
    const serialized = JSON.stringify(value);
    if (!seen.has(serialized)) {
      seen.add(serialized);
      cleaned[key] = value;
    }
  }

  return cleaned;
}

export function enforceUserIdConsistency<T extends Record<string, any>>(context: T): T {
  const wids = new Set<string>();
  const aids = new Set<string>();

  const extractIdentifiers = (obj: any, path: string[] = []) => {
    if (!obj || typeof obj !== 'object') return;

    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string' && value) {
        if (key === 'wid') {
          if (!isValidWid(value)) {
            throw new IdentityError(`Invalid wid format: ${value}`, {
              identifierType: 'wid',
              identifierValue: value,
              context: path.join('.'),
            });
          }
          wids.add(value);
        }

        if (key === 'aid') {
          if (!isValidAid(value)) {
            throw new IdentityError(`Invalid aid format: ${value}`, {
              identifierType: 'aid',
              identifierValue: value,
              context: path.join('.'),
            });
          }
          aids.add(value);
        }

        if (key === 'userId' && path.length === 0) {
          wids.add(value);
        }
      }

      if (typeof value === 'object') {
        extractIdentifiers(value, [...path, key]);
      }
    }
  };

  extractIdentifiers(context);

  if (wids.size > 1) {
    throw new IdentityError(`Multiple WhatsApp IDs (wid) detected in context: ${Array.from(wids).join(', ')}`, {
      identifierType: 'wid',
      context: 'enforceUserIdConsistency',
    });
  }

  if (aids.size > 1) {
    throw new IdentityError(`Multiple Account IDs (aid) detected in context: ${Array.from(aids).join(', ')}`, {
      identifierType: 'aid',
      context: 'enforceUserIdConsistency',
    });
  }

  return context;
}

/**
 * Apply the full general-purpose cleaning pipeline.
 * Runtime agent context uses a narrower path in contextBuilder.ts.
 */
export function cleanContext<T extends Record<string, any>>(context: T): Partial<T> {
  let cleaned = context;
  cleaned = removeEmptyFields(cleaned) as T;
  cleaned = deduplicateContext(cleaned);
  cleaned = enforceUserIdConsistency(cleaned);
  return cleaned;
}
