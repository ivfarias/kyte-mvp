import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const deadFiles = [
  ['constants/engagement.ts', '../../../shared/constants/engagement.ts'],
  ['utils/identity.ts', '../../../shared/utils/identity.ts'],
  ['utils/whatsapp.ts', '../../../shared/utils/whatsapp.ts'],
  ['utils/language.ts', '../../../shared/utils/language.ts'],
] as const;

describe('dead files removed', () => {
  for (const [name, rel] of deadFiles) {
    it(`${name} does not exist`, () => {
      const filePath = path.resolve(__dirname, rel);
      expect(fs.existsSync(filePath)).toBe(false);
    });
  }
});
