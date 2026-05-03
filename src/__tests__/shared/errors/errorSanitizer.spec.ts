import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { sanitizeError } from '../../../shared/errors/errorSanitizer.js';

describe('Error Sanitization', () => {
  let originalEnv: string | undefined;

  beforeEach(() => {
    originalEnv = process.env.NODE_ENV;
  });

  afterEach(() => {
    if (originalEnv !== undefined) {
      process.env.NODE_ENV = originalEnv;
    } else {
      delete process.env.NODE_ENV;
    }
  });

  describe('Production Environment', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'production';
    });

    it('should sanitize errors in production', () => {
      const error = new Error('Database connection failed at /var/lib/mongo');
      const sanitized = sanitizeError(error);

      expect(sanitized.message).toBe('An error occurred');
      expect(sanitized.stack).toBeUndefined();
    });

    it('should not include stack traces in production', () => {
      const error = new Error('Sensitive error with path');
      const sanitized = sanitizeError(error, true);

      expect(sanitized.stack).toBeUndefined();
    });

    it('should include error code in production', () => {
      const error = new TypeError('Type mismatch');
      const sanitized = sanitizeError(error);

      expect(sanitized.code).toBe('TypeError');
    });

    it('should handle non-Error objects in production', () => {
      const sanitized = sanitizeError('string error');

      expect(sanitized.message).toBe('An unexpected error occurred');
      expect(sanitized.code).toBe('UNKNOWN_ERROR');
      expect(sanitized.stack).toBeUndefined();
    });

    it('should handle null errors in production', () => {
      const sanitized = sanitizeError(null);

      expect(sanitized.message).toBe('An unexpected error occurred');
      expect(sanitized.code).toBe('UNKNOWN_ERROR');
    });
  });

  describe('Development Environment', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'development';
    });

    it('should include details in development', () => {
      const error = new Error('Test error');
      const sanitized = sanitizeError(error, true);

      expect(sanitized.message).toBe('Test error');
      expect(sanitized.stack).toBeDefined();
    });

    it('should include error message in development', () => {
      const error = new Error('Detailed error message');
      const sanitized = sanitizeError(error);

      expect(sanitized.message).toBe('Detailed error message');
    });

    it('should include stack when requested in development', () => {
      const error = new Error('Test');
      const sanitized = sanitizeError(error, true);

      expect(sanitized.stack).toBeDefined();
      expect(sanitized.stack).toContain('Error: Test');
    });

    it('should not include stack by default in development', () => {
      const error = new Error('Test');
      const sanitized = sanitizeError(error, false);

      expect(sanitized.stack).toBeUndefined();
    });

    it('should handle custom error names in development', () => {
      const error = new Error('Custom error');
      error.name = 'CustomError';
      const sanitized = sanitizeError(error);

      expect(sanitized.code).toBe('CustomError');
    });
  });

  describe('Test Environment', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'test';
    });

    it('should treat test environment as production', () => {
      const error = new Error('Test environment error');
      const sanitized = sanitizeError(error);

      expect(sanitized.message).toBe('An error occurred');
      expect(sanitized.stack).toBeUndefined();
    });
  });

  describe('Edge Cases', () => {
    it('should handle errors without names', () => {
      const error = new Error('No name error');
      delete (error as Error & { name?: string }).name;
      const sanitized = sanitizeError(error);

      expect(sanitized.code).toBe('ERROR');
    });

    it('should handle undefined input', () => {
      const sanitized = sanitizeError(undefined);

      expect(sanitized.message).toBe('An unexpected error occurred');
      expect(sanitized.code).toBe('UNKNOWN_ERROR');
    });

    it('should handle objects without Error interface', () => {
      const fakeError = { message: 'fake', code: 'FAKE' };
      const sanitized = sanitizeError(fakeError);

      expect(sanitized.message).toBe('An unexpected error occurred');
      expect(sanitized.code).toBe('UNKNOWN_ERROR');
    });
  });
});
