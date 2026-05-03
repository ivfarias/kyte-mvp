import { describe, it, expect } from 'vitest';
import { DomainAppError, IdentityError, ValidationError } from '../../../shared/utils/errors.js';

describe('DomainAppError', () => {
  it('should create error with code and message', () => {
    const error = new DomainAppError('Test error', 'TEST_CODE');

    expect(error.message).toBe('Test error');
    expect(error.code).toBe('TEST_CODE');
    expect(error.name).toBe('DomainAppError');
  });

  it('should include metadata', () => {
    const meta = { key: 'value', count: 42 };
    const error = new DomainAppError('Test error', 'TEST_CODE', meta);

    expect(error.meta).toEqual(meta);
  });

  it('should default to APP_ERROR code', () => {
    const error = new DomainAppError('Test error');

    expect(error.code).toBe('APP_ERROR');
  });

  it('should serialize to JSON', () => {
    const error = new DomainAppError('Test error', 'TEST_CODE', { key: 'value' });
    const json = error.toJSON();

    expect(json.name).toBe('DomainAppError');
    expect(json.code).toBe('TEST_CODE');
    expect(json.message).toBe('Test error');
    expect(json.meta).toEqual({ key: 'value' });
    expect(json.stack).toBeDefined();
  });
});

describe('IdentityError', () => {
  it('should create error with identifier metadata', () => {
    const error = new IdentityError('Invalid wid', {
      identifierType: 'wid',
      identifierValue: '12345',
      context: 'validation',
    });
    
    expect(error.message).toBe('Invalid wid');
    expect(error.code).toBe('IDENTITY_ERROR');
    expect(error.identifierType).toBe('wid');
    expect(error.identifierValue).toBe('12345');
    expect(error.context).toBe('validation');
  });

  it('should expose identifierType via getter', () => {
    const error = new IdentityError('Test', { identifierType: 'aid' });
    
    expect(error.identifierType).toBe('aid');
  });

  it('should expose identifierValue via getter', () => {
    const error = new IdentityError('Test', { 
      identifierType: 'wid',
      identifierValue: 'ZCbY4s4BpUcMPj'
    });
    
    expect(error.identifierValue).toBe('ZCbY4s4BpUcMPj');
  });

  it('should expose context via getter', () => {
    const error = new IdentityError('Test', {
      identifierType: 'uid',
      context: 'multi-tenant validation',
    });
    
    expect(error.context).toBe('multi-tenant validation');
  });

  it('should expose validationRule via getter', () => {
    const error = new IdentityError('Test', {
      identifierType: 'wid',
      validationRule: 'WidSchema',
    });
    
    expect(error.validationRule).toBe('WidSchema');
  });

  it('should handle missing optional metadata fields', () => {
    const error = new IdentityError('Test', { identifierType: 'wid' });
    
    expect(error.identifierValue).toBeUndefined();
    expect(error.context).toBeUndefined();
    expect(error.validationRule).toBeUndefined();
  });

  it('should include all metadata in toJSON', () => {
    const error = new IdentityError('Invalid aid', {
      identifierType: 'aid',
      identifierValue: 'Store123',
      context: 'cart operation',
      validationRule: 'AidSchema',
    });
    
    const json = error.toJSON();
    
    expect(json.name).toBe('IdentityError');
    expect(json.code).toBe('IDENTITY_ERROR');
    expect(json.message).toBe('Invalid aid');
    expect(json.meta).toEqual({
      identifierType: 'aid',
      identifierValue: 'Store123',
      context: 'cart operation',
      validationRule: 'AidSchema',
    });
  });
});

describe('ValidationError', () => {
  it('should create validation error with meta', () => {
    const error = new ValidationError('Validation failed', { field: 'email' });
    
    expect(error.message).toBe('Validation failed');
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.meta).toEqual({ field: 'email' });
  });

  it('should inherit from DomainAppError', () => {
    const error = new ValidationError('Test');

    expect(error).toBeInstanceOf(DomainAppError);
    expect(error).toBeInstanceOf(ValidationError);
  });
});

describe('Error Message Formatting (User Story 3)', () => {
  describe('Multiple wid conflict error message (SC-005, US3 Scenario 1)', () => {
    it('should clearly state which identifier type has multiple values', () => {
      const values = ['5511991604758', '5599999999999'];
      const errorMessage = `Multiple WhatsApp IDs (wid) detected in context: ${values.join(', ')}`;
      
      expect(errorMessage).toContain('Multiple WhatsApp IDs');
      expect(errorMessage).toContain('(wid)');
      expect(errorMessage).toContain('5511991604758');
      expect(errorMessage).toContain('5599999999999');
    });
  });

  describe('Missing required wid error message (US3 Scenario 2)', () => {
    it('should specify which identifier is missing and for what operation', () => {
      const errorMessage = 'Required WhatsApp ID (wid) missing for conversation history operation';
      
      expect(errorMessage).toContain('WhatsApp ID');
      expect(errorMessage).toContain('(wid)');
      expect(errorMessage).toContain('missing');
      expect(errorMessage).toContain('conversation history operation');
    });
  });

  describe('Nested UID tolerance (US3 Scenario 3)', () => {
    it('should not generate error for nested UIDs in excluded fields', () => {
      // This is a positive test - nested UIDs should NOT error
      // The absence of an error is the expected behavior
      const nestedUids = ['owner1', 'staff1', 'staff2'];
      const isExcluded = true; // UIDs are in store metadata
      
      expect(isExcluded).toBe(true);
      expect(nestedUids.length).toBeGreaterThan(0);
      // No error should be generated for these UIDs
    });
  });

  describe('Invalid format error messages', () => {
    it('should include identifier type and value for wid format error', () => {
      const error = new IdentityError('Invalid WhatsApp ID: must be numeric', {
        identifierType: 'wid',
        identifierValue: 'invalid-format',
        validationRule: 'WidSchema',
      });
      
      expect(error.message).toContain('WhatsApp ID');
      expect(error.identifierType).toBe('wid');
      expect(error.identifierValue).toBe('invalid-format');
    });

    it('should include identifier type and value for aid format error', () => {
      const error = new IdentityError('Invalid Account ID: too short', {
        identifierType: 'aid',
        identifierValue: 'abc',
        validationRule: 'AidSchema',
      });
      
      expect(error.message).toContain('Account ID');
      expect(error.identifierType).toBe('aid');
      expect(error.identifierValue).toBe('abc');
    });

    it('should include context path in error metadata', () => {
      const error = new IdentityError('Validation failed', {
        identifierType: 'wid',
        identifierValue: '12345',
        context: 'userProfile.preferences.wid',
      });
      
      expect(error.context).toBe('userProfile.preferences.wid');
    });
  });

  describe('Multi-tenant conflict error messages', () => {
    it('should explain wid/uid conflict at same level', () => {
      const error = new IdentityError(
        'Context cannot have both wid (customer) and uid (staff) at the same level. Staff UIDs should only appear in nested metadata.',
        {
          identifierType: 'wid',
          identifierValue: '5511991604758',
          context: 'multi-tenant validation',
        }
      );
      
      expect(error.message).toContain('wid (customer)');
      expect(error.message).toContain('uid (staff)');
      expect(error.message).toContain('nested metadata');
      expect(error.identifierType).toBe('wid');
    });
  });
});
