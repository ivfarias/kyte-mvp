import { describe, it, expect } from 'vitest';
import {
  validateWid,
  validateAid,
  validateUid,
  validateIdentityContext,
} from '../../../shared/utils/validation/identityValidator.js';
import { IdentityError } from '../../../shared/utils/errors.js';

describe('identityValidator', () => {
  describe('validateWid', () => {
    it('should validate correct WhatsApp IDs', () => {
      expect(validateWid('5511991604758')).toBe('5511991604758');
      expect(validateWid('1234567890')).toBe('1234567890');
      expect(validateWid('123456789012345')).toBe('123456789012345');
    });

    it('should reject WhatsApp IDs that are too short', () => {
      expect(() => validateWid('123456789')).toThrow(IdentityError);
      expect(() => validateWid('12345')).toThrow('at least 10 characters');
    });

    it('should reject WhatsApp IDs that are too long', () => {
      expect(() => validateWid('1234567890123456')).toThrow(IdentityError);
      expect(() => validateWid('12345678901234567890')).toThrow('at most 15 characters');
    });

    it('should reject WhatsApp IDs with non-digit characters', () => {
      expect(() => validateWid('551199160475a')).toThrow(IdentityError);
      expect(() => validateWid('5511-99160-4758')).toThrow('only digits');
    });
  });

  describe('validateAid', () => {
    it('should validate correct Account IDs', () => {
      expect(validateAid('ZCbY4s4BpUcMPj')).toBe('ZCbY4s4BpUcMPj');
      expect(validateAid('account_123')).toBe('account_123');
      expect(validateAid('store-456')).toBe('store-456');
    });

    it('should reject Account IDs that are too short', () => {
      expect(() => validateAid('abc123')).toThrow(IdentityError);
      expect(() => validateAid('short')).toThrow('at least 8 characters');
    });

    it('should reject Account IDs that are too long', () => {
      const longId = 'a'.repeat(33);
      expect(() => validateAid(longId)).toThrow(IdentityError);
      expect(() => validateAid(longId)).toThrow('at most 32 characters');
    });

    it('should reject Account IDs with invalid characters', () => {
      expect(() => validateAid('account@123')).toThrow(IdentityError);
      expect(() => validateAid('store#456')).toThrow('alphanumeric');
    });
  });

  describe('validateUid', () => {
    it('should validate correct User IDs', () => {
      expect(validateUid('user_abc123')).toBe('user_abc123');
      expect(validateUid('staff_xyz789')).toBe('staff_xyz789');
      expect(validateUid('admin-001')).toBe('admin-001');
    });

    it('should reject User IDs that are too short', () => {
      expect(() => validateUid('usr')).toThrow(IdentityError);
      expect(() => validateUid('ab12')).toThrow('at least 5 characters');
    });

    it('should reject User IDs that are too long', () => {
      const longId = 'u'.repeat(65);
      expect(() => validateUid(longId)).toThrow(IdentityError);
      expect(() => validateUid(longId)).toThrow('at most 64 characters');
    });

    it('should reject User IDs with invalid characters', () => {
      expect(() => validateUid('user@abc')).toThrow(IdentityError);
      expect(() => validateUid('staff#xyz')).toThrow('alphanumeric');
    });
  });

  describe('validateIdentityContext', () => {
    it('should validate correct identity context', () => {
      const result = validateIdentityContext({
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
        uid: 'user_abc123',
      });

      expect(result.valid).toBe(true);
      expect(result.errors).toBeUndefined();
      expect(result.identities).toEqual({
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
        uid: 'user_abc123',
      });
    });

    it('should handle partial identity context', () => {
      const result = validateIdentityContext({
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
      });

      expect(result.valid).toBe(true);
      expect(result.identities).toEqual({
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
      });
    });

    it('should return errors for invalid identities', () => {
      const result = validateIdentityContext({
        wid: 'invalid',
        aid: 'abc',
        uid: 'u',
      });

      expect(result.valid).toBe(false);
      expect(result.errors).toBeDefined();
      expect(result.errors?.length).toBeGreaterThan(0);
    });

    it('should handle empty context', () => {
      const result = validateIdentityContext({});

      expect(result.valid).toBe(true);
      expect(result.identities).toBeUndefined();
    });
  });
});
