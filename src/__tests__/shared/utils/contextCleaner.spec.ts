import { describe, it, expect } from 'vitest';
import {
  removeEmptyFields,
  deduplicateContext,
  enforceUserIdConsistency,
  cleanContext,
} from '../../../shared/utils/contextCleaner.js';
import { IdentityError } from '../../../shared/utils/errors.js';

describe('contextCleaner', () => {
  describe('removeEmptyFields', () => {
    it('should remove undefined, null, and empty string fields', () => {
      const input = {
        name: 'John',
        age: undefined,
        email: null,
        phone: '',
        address: 'Street',
      };

      const result = removeEmptyFields(input);

      expect(result).toEqual({
        name: 'John',
        address: 'Street',
      });
    });

    it('should handle nested objects recursively', () => {
      const input = {
        user: {
          name: 'John',
          email: null,
          profile: {
            bio: '',
            avatar: 'url',
          },
        },
      };

      const result = removeEmptyFields(input);

      expect(result).toEqual({
        user: {
          name: 'John',
          profile: {
            avatar: 'url',
          },
        },
      });
    });

    it('should preserve arrays', () => {
      const input = {
        items: [1, 2, 3],
        empty: [],
      };

      const result = removeEmptyFields(input);

      expect(result).toEqual({
        items: [1, 2, 3],
        empty: [],
      });
    });

    it('should preserve class instances (services)', () => {
      // Mock service class
      class MockService {
        getCategories() {
          return ['category1', 'category2'];
        }
      }

      const service = new MockService();
      const input = {
        mockService: service,
        userId: '123',
        emptyField: null,
      };

      const result = removeEmptyFields(input);

      // Service should be preserved
      expect(result.mockService).toBe(service);
      expect(result.mockService).toBeInstanceOf(MockService);

      // Methods should still be accessible
      expect(typeof result.mockService?.getCategories).toBe('function');
      expect(result.mockService?.getCategories()).toEqual(['category1', 'category2']);

      // Other fields should be handled normally
      expect(result.userId).toBe('123');
      expect(result.emptyField).toBeUndefined();
    });

    it('should preserve multiple service instances', () => {
      class ServiceA {
        methodA() { return 'A'; }
      }
      class ServiceB {
        methodB() { return 'B'; }
      }

      const input = {
        serviceA: new ServiceA(),
        serviceB: new ServiceB(),
        plainObject: { key: 'value', empty: null },
      };

      const result = removeEmptyFields(input);

      expect(result.serviceA).toBeInstanceOf(ServiceA);
      expect(result.serviceB).toBeInstanceOf(ServiceB);
      expect(result.serviceA?.methodA()).toBe('A');
      expect(result.serviceB?.methodB()).toBe('B');
      
      // Plain object should still be cleaned
      expect(result.plainObject).toEqual({ key: 'value' });
    });

    it('should distinguish between plain objects and class instances', () => {
      class CustomClass {
        getValue() { return 42; }
      }

      const input = {
        classInstance: new CustomClass(),
        plainObject: { nested: { value: 'test', empty: null } },
        emptyPlainObject: { empty: null, alsoEmpty: undefined },
      };

      const result = removeEmptyFields(input);

      // Class instance preserved
      expect(result.classInstance).toBeInstanceOf(CustomClass);
      
      // Empty plain object removed (all fields were null/undefined)
      expect(result.emptyPlainObject).toBeUndefined();
      
      // Plain object with nested cleaned structure preserved
      expect(result.plainObject).toEqual({ nested: { value: 'test' } });
    });
  });

  describe('deduplicateContext', () => {
    it('should remove duplicate values', () => {
      const input = {
        user1: { name: 'John', age: 30 },
        user2: { name: 'John', age: 30 },
        user3: { name: 'Jane', age: 25 },
      };

      const result = deduplicateContext(input);

      expect(Object.keys(result)).toHaveLength(2);
      expect(result.user1).toEqual({ name: 'John', age: 30 });
      expect(result.user3).toEqual({ name: 'Jane', age: 25 });
    });
  });

  describe('enforceUserIdConsistency', () => {
    it('should accept context with single valid wid', () => {
      const input = {
        wid: '5511991604758',
        message: 'Hello',
      };

      expect(() => enforceUserIdConsistency(input)).not.toThrow();
    });

    it('should accept context with single valid aid', () => {
      const input = {
        aid: 'ZCbY4s4BpUcMPj',
        message: 'Hello',
      };

      expect(() => enforceUserIdConsistency(input)).not.toThrow();
    });

    it('should accept context with both wid and aid', () => {
      const input = {
        wid: '5511991604758',
        aid: 'ZCbY4s4BpUcMPj',
        message: 'Hello',
      };

      expect(() => enforceUserIdConsistency(input)).not.toThrow();
    });

    it('should throw error for multiple wids', () => {
      const input = {
        wid: '5511991604758',
        nested: {
          wid: '5511999999999',
        },
      };

      expect(() => enforceUserIdConsistency(input)).toThrow(IdentityError);
      expect(() => enforceUserIdConsistency(input)).toThrow('Multiple WhatsApp IDs');
    });

    it('should throw error for invalid wid format', () => {
      const input = {
        wid: 'invalid-wid',
      };

      expect(() => enforceUserIdConsistency(input)).toThrow(IdentityError);
      expect(() => enforceUserIdConsistency(input)).toThrow('Invalid wid format');
    });

    it('should throw error for invalid aid format', () => {
      const input = {
        aid: 'abc',
      };

      expect(() => enforceUserIdConsistency(input)).toThrow(IdentityError);
      expect(() => enforceUserIdConsistency(input)).toThrow('Invalid aid format');
    });

    it('should handle legacy userId field', () => {
      const input = {
        userId: '5511991604758',
        message: 'Hello',
      };

      expect(() => enforceUserIdConsistency(input)).not.toThrow();
    });
  });

  describe('cleanContext', () => {
    it('should apply full cleaning pipeline', () => {
      const input = {
        wid: '5511991604758',
        message: 'Hello',
        empty: null,
        duplicate1: { data: 'value' },
        duplicate2: { data: 'value' },
      };

      const result = cleanContext(input);

      expect(result.wid).toBe('5511991604758');
      expect(result.message).toBe('Hello');
      expect(result.empty).toBeUndefined();
      expect(Object.keys(result)).toHaveLength(3);
    });
  });
});
