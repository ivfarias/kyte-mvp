import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { findOptionalFields, validateToolSchema } from '../../../tools/validation/schemaValidator.js';

describe('findOptionalFields', () => {
  it('detects optional fields inside z.array(z.object(...))', () => {
    const schema = z.object({
      items: z.array(z.object({
        name: z.string(),
        maybe: z.string().optional(),
      })),
    });

    const result = findOptionalFields(schema);

    expect(result).toContain('items.[].maybe');
  });
});

describe('schemaValidator OpenAI compatibility checks', () => {
  it('flags propertyNames usage from z.record', () => {
    const schema = z.object({
      payload: z.record(z.string(), z.unknown()).nullable(),
    });

    const result = validateToolSchema(schema, 'record_tool');
    expect(result.valid).toBe(false);
    expect(result.issues.join('\n')).toContain('propertyNames');
  });

  it('allows empty passthrough additionalProperties objects', () => {
    const schema = z.object({
      payload: z.object({}).passthrough().nullable(),
    });

    const result = validateToolSchema(schema, 'passthrough_tool');
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it('flags optional payload maps because OpenAI requires every property key in required', () => {
    const schema = z.object({
      action: z.string(),
      payload: z.object({}).catchall(z.string()).optional().nullable(),
    }).strict();

    const result = validateToolSchema(schema, 'typed_payload_tool');
    expect(result.valid).toBe(false);
    expect(result.issues.join('\n')).toContain('payload');
  });

  it('flags JSON schemas whose required array omits declared properties', () => {
    const schema = {
      type: 'object',
      properties: {
        plan: { type: 'string' },
        recurrence: { type: 'string' },
      },
      required: ['plan'],
      additionalProperties: false,
    };

    const result = validateToolSchema(schema, 'json_schema_tool');
    expect(result.valid).toBe(false);
    expect(result.issues.join('\n')).toContain('required must include every property key');
  });
});
