import { configDefaults } from 'vitest/config';
import { describe, expect, it } from 'vitest';

import vitestConfig from '../../../vitest.config.js';

describe('vitest collection config', () => {
  it('excludes workspace and generated-artifact paths only', () => {
    const exclude = vitestConfig.test?.exclude ?? [];

    for (const pattern of [
      '**/.worktrees/**',
      '**/logs/**',
      '**/docs/qa/generated/**',
    ]) {
      expect(exclude).toContain(pattern);
    }

    expect(exclude).toHaveLength(configDefaults.exclude.length + 3);
  });

  it('merges configDefaults.exclude so node_modules, dist, and .git remain excluded', () => {
    const exclude = vitestConfig.test?.exclude ?? [];

    for (const defaultPattern of configDefaults.exclude) {
      expect(exclude).toContain(defaultPattern);
    }
  });
});
