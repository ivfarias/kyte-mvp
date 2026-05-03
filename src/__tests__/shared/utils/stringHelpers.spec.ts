import { describe, expect, it } from 'vitest';
import * as exports from '../../../shared/utils/stringHelpers.js';

describe('stringHelpers exports', () => {
  it('exports only asString (safeJson removed)', () => {
    const keys = Object.keys(exports);
    expect(keys).toEqual(['asString']);
  });

  it('asString returns trimmed string for valid input', () => {
    expect(exports.asString('  hello  ')).toBe('hello');
  });

  it('asString returns undefined for empty string', () => {
    expect(exports.asString('')).toBeUndefined();
  });
});
