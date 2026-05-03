import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { safeJsonParse, SafeJsonError } from '../../../shared/utils/safeJson.js';

describe('safeJsonParse', () => {
  const simpleSchema = z.object({
    name: z.string(),
    value: z.number()
  }).strict();

  it('should parse valid JSON', () => {
    const result = safeJsonParse(
      '{"name":"test","value":42}',
      simpleSchema
    );
    expect(result).toEqual({ name: 'test', value: 42 });
  });

  it('should reject malformed JSON', () => {
    expect(() =>
      safeJsonParse('{invalid}', simpleSchema)
    ).toThrow(SafeJsonError);
  });

  it('should block prototype pollution', () => {
    const malicious = '{"__proto__":{"isAdmin":true}}';
    expect(() =>
      safeJsonParse(malicious, simpleSchema)
    ).toThrow(SafeJsonError);
  });

  it('should block constructor pollution', () => {
    const malicious = '{"constructor":{"prototype":{"isAdmin":true}}}';
    expect(() =>
      safeJsonParse(malicious, simpleSchema)
    ).toThrow(SafeJsonError);
  });

  it('should enforce length limits', () => {
    const longString = '{"name":"' + 'a'.repeat(10000) + '","value":1}';
    expect(() =>
      safeJsonParse(longString, simpleSchema, 1000)
    ).toThrow(SafeJsonError);
  });

  it('should validate against schema', () => {
    const invalid = '{"name":"test","value":"not-a-number"}';
    expect(() =>
      safeJsonParse(invalid, simpleSchema)
    ).toThrow(SafeJsonError);
  });

  it('should reject unknown keys in strict schema', () => {
    const withUnknown = '{"name":"test","value":42,"extra":"field"}';
    expect(() =>
      safeJsonParse(withUnknown, simpleSchema)
    ).toThrow(SafeJsonError);
  });

  it('should throw SafeJsonError with correct type for parse errors', () => {
    try {
      safeJsonParse('{invalid}', simpleSchema);
      expect.fail('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(SafeJsonError);
      expect((error as SafeJsonError).type).toBe('PARSE_ERROR');
    }
  });

  it('should throw SafeJsonError with correct type for validation errors', () => {
    try {
      safeJsonParse('{"name":"test"}', simpleSchema);
      expect.fail('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(SafeJsonError);
      expect((error as SafeJsonError).type).toBe('VALIDATION_ERROR');
    }
  });

  it('should handle nested objects', () => {
    const nestedSchema = z.object({
      user: z.object({
        name: z.string(),
        age: z.number()
      })
    }).strict();

    const result = safeJsonParse(
      '{"user":{"name":"John","age":30}}',
      nestedSchema
    );
    expect(result).toEqual({ user: { name: 'John', age: 30 } });
  });

  it('should handle arrays', () => {
    const arraySchema = z.object({
      items: z.array(z.string())
    }).strict();

    const result = safeJsonParse(
      '{"items":["a","b","c"]}',
      arraySchema
    );
    expect(result).toEqual({ items: ['a', 'b', 'c'] });
  });

  it('should respect custom maxLength parameter', () => {
    const shortInput = '{"name":"test","value":42}';
    expect(() =>
      safeJsonParse(shortInput, simpleSchema, 20)
    ).toThrow(SafeJsonError);
  });

  it('should handle optional fields', () => {
    const optionalSchema = z.object({
      required: z.string(),
      optional: z.number().optional()
    }).strict();

    const result = safeJsonParse(
      '{"required":"test"}',
      optionalSchema
    );
    expect(result).toEqual({ required: 'test' });
  });
});
