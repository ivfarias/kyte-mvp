import type { AppRunContext } from '../../types/AppRunContext.js';
import type { IdentityContext } from '../../types/identity/Identity.js';
import { validateWid, validateAid, validateUid } from './identityValidator.js';
import { IdentityError } from '../errors.js';

export function validateIdentity(context: IdentityContext): IdentityContext & { wid: string } {
  if (!context.wid) {
    throw new IdentityError('WhatsApp ID (wid) is required in context.', {
      identifierType: 'wid',
      context: 'identity validation',
    });
  }

  const validated: IdentityContext & { wid: string } = {
    wid: validateWid(context.wid),
  };

  if (context.aid !== undefined) {
    validated.aid = validateAid(context.aid);
  }

  if (context.uid !== undefined) {
    validated.uid = validateUid(context.uid);
  }

  return validated;
}

function collectValidationErrors(identityContext: IdentityContext): string[] {
  const errors: string[] = [];
  const validators: [string, unknown, typeof validateWid][] = [
    ['wid', identityContext.wid, validateWid],
    ['aid', identityContext.aid, validateAid],
    ['uid', identityContext.uid, validateUid],
  ];

  for (const [, value, validate] of validators) {
    if (value === undefined) continue;
    try {
      validate(value);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return errors;
}

export function validateRunContextIdentities(context: AppRunContext): void {
  const errors = collectValidationErrors(context);
  if (errors.length > 0) {
    throw new IdentityError(`RunContext validation failed: ${errors.join('; ')}`, {
      identifierType: 'wid',
      context: 'RunContext',
    });
  }
}

export function extractIdentitiesFromContext(context: AppRunContext): {
  wid?: string;
  aid?: string;
  uid?: string;
} {
  const identities: { wid?: string; aid?: string; uid?: string } = {};
  const identityContext: IdentityContext = context;
  const { wid, aid, uid } = identityContext;

  if (wid) identities.wid = validateWid(wid);
  if (aid) identities.aid = validateAid(aid);
  if (uid) identities.uid = validateUid(uid);

  return identities;
}
