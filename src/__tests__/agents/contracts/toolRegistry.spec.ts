import { describe, expect, it } from 'vitest';

import {
  getRegisteredToolsForAgent,
  getRegisteredToolsForUserSkills,
  getCompactToolDescriptor,
} from '../../../agents/contracts/toolRegistry.js';

describe('toolRegistry', () => {
  it('keeps the portfolio user-skill allowlist narrower than the full portfolio tool registry', () => {
    const portfolioTools = getRegisteredToolsForAgent('portfolio');
    const userSkillTools = getRegisteredToolsForUserSkills('portfolio');

    expect(userSkillTools.length).toBeLessThan(portfolioTools.length);
    expect(userSkillTools).not.toContain('list_skills');
    expect(userSkillTools).not.toContain('publish_skill');
  });

  it('returns empty registries for deprecated expertise agents', () => {
    expect(getRegisteredToolsForAgent('finance')).toEqual([]);
    expect(getRegisteredToolsForAgent('operations')).toEqual([]);
    expect(getRegisteredToolsForAgent('retail')).toEqual([]);
    expect(getRegisteredToolsForAgent('digital')).toEqual([]);
  });
});

describe('getCompactToolDescriptor', () => {
  it('returns a compact descriptor for connect_kyte_account', () => {
    const descriptor = getCompactToolDescriptor('connect_kyte_account');
    expect(descriptor).not.toBeNull();
    expect(descriptor?.when).toBe('only_after_real_email');
  });

  it('returns null for unknown tools', () => {
    expect(getCompactToolDescriptor('some_unknown_tool')).toBeNull();
    expect(getCompactToolDescriptor('search_products')).toBeNull();
  });

  it('provides compact descriptors for all core portfolio tools', () => {
    const coreTools = ['get_user_profile', 'update_user_profile', 'suggest_kyte', 'ingest_user_file'];
    for (const name of coreTools) {
      expect(getCompactToolDescriptor(name)).not.toBeNull();
    }
  });
});
