import { describe, expect, it } from 'vitest';
import * as exports from '../../../shared/utils/apiPayloads.js';

describe('apiPayloads exports after dead code removal', () => {
  it('does not export generateMessageId', () => {
    expect('generateMessageId' in exports).toBe(false);
  });

  it('still exports expected live functions', () => {
    expect(typeof exports.buildAgentIdentifiers).toBe('function');
    expect(typeof exports.ensureIsoTimestamp).toBe('function');
    expect(typeof exports.standardAgentType).toBe('function');
  });
});
