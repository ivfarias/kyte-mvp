import { WidSchema, AidSchema, UidSchema } from '../../types/identity/schemas.js';
import type { IdentityValidationResult } from '../../types/identity/Identity.js';
import { IdentityError } from '../errors.js';
import { createLogger } from '../logging.js';

const logger = createLogger('identityValidator');

type IdentifierType = 'wid' | 'aid' | 'uid';
type IdentityValidatorInput = {
  label: string;
  identifierType: IdentifierType;
  validationRule: 'WidSchema' | 'AidSchema' | 'UidSchema';
  parse: (candidate: unknown) => ReturnType<typeof WidSchema.safeParse>;
};

const WID_VALIDATOR: IdentityValidatorInput = {
  label: 'WhatsApp ID',
  identifierType: 'wid',
  validationRule: 'WidSchema',
  parse: (candidate) => WidSchema.safeParse(candidate),
};

const AID_VALIDATOR: IdentityValidatorInput = {
  label: 'Account ID',
  identifierType: 'aid',
  validationRule: 'AidSchema',
  parse: (candidate) => AidSchema.safeParse(candidate),
};

const UID_VALIDATOR: IdentityValidatorInput = {
  label: 'User ID',
  identifierType: 'uid',
  validationRule: 'UidSchema',
  parse: (candidate) => UidSchema.safeParse(candidate),
};

function validateIdentity(
  value: unknown,
  input: IdentityValidatorInput
): string {
  const result = input.parse(value);
  if (result.success) return result.data;

  const errorMessage = `Invalid ${input.label}: ${result.error.issues.map((issue) => issue.message).join(', ')}`;
  if (process.env.NODE_ENV !== 'test') {
    logger.warn(`${input.label} validation failed`, {
      identifierType: input.identifierType,
      identifierValue: String(value),
      validationRule: input.validationRule,
      errors: result.error.issues,
    });
  }
  throw new IdentityError(errorMessage, {
    identifierType: input.identifierType,
    identifierValue: String(value),
    validationRule: input.validationRule,
  });
}

export function validateWid(wid: unknown): string {
  return validateIdentity(wid, WID_VALIDATOR);
}

export function validateAid(aid: unknown): string {
  return validateIdentity(aid, AID_VALIDATOR);
}

export function validateUid(uid: unknown): string {
  return validateIdentity(uid, UID_VALIDATOR);
}

export function validateIdentityContext(context: {
  wid?: unknown;
  aid?: unknown;
  uid?: unknown;
}): IdentityValidationResult {
  const errors: string[] = [];
  const identities: { wid?: string; aid?: string; uid?: string } = {};

  const validators: [string, unknown, typeof validateWid][] = [
    ['wid', context.wid, validateWid],
    ['aid', context.aid, validateAid],
    ['uid', context.uid, validateUid],
  ];

  for (const [key, value, validate] of validators) {
    if (value === undefined) continue;
    try {
      identities[key as keyof typeof identities] = validate(value);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    valid: errors.length === 0,
    errors: errors.length > 0 ? errors : undefined,
    identities: Object.keys(identities).length > 0 ? identities : undefined,
  };
}
