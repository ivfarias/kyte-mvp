import { describe, it, expect } from 'vitest';
import {
  validateRunContextIdentities,
  extractIdentitiesFromContext,
} from '../../../shared/utils/validation/contextValidator.js';
import { IdentityError } from '../../../shared/utils/errors.js';
import type { AppRunContext } from '../../../shared/types/AppRunContext.js';

const asRunContext = (value: Partial<AppRunContext>): AppRunContext =>
  value as AppRunContext;

describe('contextValidator', () => {
  describe('validateRunContextIdentities', () => {
    it('should validate valid wid', () => {
      const context = asRunContext({ wid: '5511991604758' });
      expect(() => validateRunContextIdentities(context)).not.toThrow();
    });

    it('should validate valid aid', () => {
      const context = asRunContext({ aid: 'ZCbY4s4BpUcMPj' });
      expect(() => validateRunContextIdentities(context)).not.toThrow();
    });

    it('should validate valid uid', () => {
      const context = asRunContext({ uid: 'RxX4CfHg8XSYYH84jbFwOoV8ONw2' });
      expect(() => validateRunContextIdentities(context)).not.toThrow();
    });

    it('should validate context with all three identifiers', () => {
      const context = {
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
        uid: 'RxX4CfHg8XSYYH84jbFwOoV8ONw2',
      } as AppRunContext;
      expect(() => validateRunContextIdentities(context)).not.toThrow();
    });

    it('should throw IdentityError for invalid wid', () => {
      const context = asRunContext({ wid: 'invalid' });
      expect(() => validateRunContextIdentities(context)).toThrow(IdentityError);
    });

    it('should throw IdentityError for invalid aid', () => {
      const context = asRunContext({ aid: '' });
      expect(() => validateRunContextIdentities(context)).toThrow(IdentityError);
    });

    it('should allow context without any identifiers', () => {
      const context = asRunContext({});
      expect(() => validateRunContextIdentities(context)).not.toThrow();
    });

    it('should ignore undefined identifier fields', () => {
      const context = asRunContext({ wid: undefined, aid: undefined });
      expect(() => validateRunContextIdentities(context)).not.toThrow();
    });
  });

  describe('extractIdentitiesFromContext', () => {
    it('should extract valid wid', () => {
      const context = asRunContext({ wid: '5511991604758' });
      const identities = extractIdentitiesFromContext(context);

      expect(identities.wid).toBe('5511991604758');
      expect(identities.aid).toBeUndefined();
      expect(identities.uid).toBeUndefined();
    });

    it('should extract valid aid', () => {
      const context = asRunContext({ aid: 'ZCbY4s4BpUcMPj' });
      const identities = extractIdentitiesFromContext(context);

      expect(identities.aid).toBe('ZCbY4s4BpUcMPj');
      expect(identities.wid).toBeUndefined();
      expect(identities.uid).toBeUndefined();
    });

    it('should extract valid uid', () => {
      const context = asRunContext({ uid: 'RxX4CfHg8XSYYH84jbFwOoV8ONw2' });
      const identities = extractIdentitiesFromContext(context);

      expect(identities.uid).toBe('RxX4CfHg8XSYYH84jbFwOoV8ONw2');
      expect(identities.wid).toBeUndefined();
      expect(identities.aid).toBeUndefined();
    });

    it('should extract all three identifiers', () => {
      const context = {
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
        uid: 'RxX4CfHg8XSYYH84jbFwOoV8ONw2',
      } as AppRunContext;

      const identities = extractIdentitiesFromContext(context);

      expect(identities.wid).toBe('5511991604758');
      expect(identities.aid).toBe('ZCbY4s4BpUcMPj');
      expect(identities.uid).toBe('RxX4CfHg8XSYYH84jbFwOoV8ONw2');
    });

    it('should throw IdentityError for invalid wid', () => {
      const context = asRunContext({ wid: 'invalid' });
      expect(() => extractIdentitiesFromContext(context)).toThrow(IdentityError);
    });

    it('should return empty object for context without identifiers', () => {
      const context = asRunContext({});
      const identities = extractIdentitiesFromContext(context);

      expect(identities).toEqual({});
    });

    it('should ignore undefined identifiers', () => {
      const context = asRunContext({ wid: undefined, aid: 'ZCbY4s4BpUcMPj' });
      const identities = extractIdentitiesFromContext(context);

      expect(identities.wid).toBeUndefined();
      expect(identities.aid).toBe('ZCbY4s4BpUcMPj');
    });
  });
});
