import { describe, expect, it } from 'vitest';
import { resolveVgfFocus } from '../../../agents/prompts/utils.js';

const expectedFocusByLevel: Record<number, string> = {
  0: 'fundacao',
  1: 'criar_habitos',
  2: 'criar_rotinas',
  3: 'testar_gatilhos',
};

describe('Expertise prompt VGF focus mapping', () => {
  it('maps levels in the canonical prompt utility', () => {
    Object.entries(expectedFocusByLevel).forEach(([level, expected]) => {
      expect(resolveVgfFocus(Number(level))).toBe(expected);
    });
  });
});
