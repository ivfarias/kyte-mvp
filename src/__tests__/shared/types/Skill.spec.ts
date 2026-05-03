import { describe, expect, it } from 'vitest';

import { SkillDefinitionSchema } from '../../../shared/types/Skill.js';

describe('SkillDefinitionSchema', () => {
  it('accepts a published skill with bounded instructions and allowed tools', () => {
    const parsed = SkillDefinitionSchema.parse({
      id: 'bundle-offer',
      name: 'Bundle Offer',
      status: 'published',
      allowedTools: ['get_user_profile'],
      triggers: { keywords: ['bundle'] },
      behavior: {
        goal: 'Lead with bundles first.',
        doRules: ['Offer complementary bundles first.'],
        dontRules: ['Do not invent prices.'],
      },
      priority: 80,
    });

    expect(parsed.status).toBe('published');
  });
});
