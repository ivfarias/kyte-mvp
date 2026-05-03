import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { PORTFOLIO_FALLBACK_BODY } from '../../../agents/prompts/portfolio.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROMPTS_DIR = join(__dirname, '../../../agents/prompts');

const REMOVED_SPECIALIST_PROMPT_FILES = [
  { name: 'digital', file: 'digital.ts' },
  { name: 'finance', file: 'finance.ts' },
  { name: 'operations', file: 'operations.ts' },
  { name: 'retail', file: 'retail.ts' },
];

describe('removed specialist prompts', () => {
  it.each(REMOVED_SPECIALIST_PROMPT_FILES)('$name prompt file is deleted', ({ file }) => {
    expect(existsSync(join(PROMPTS_DIR, file))).toBe(false);
  });
});

describe('portfolio fallback prompt', () => {
  it('keeps the portfolio fallback prompt contract-first and handoff-free', () => {
    expect(PORTFOLIO_FALLBACK_BODY).toContain('<contract_interpretation>');
    expect(PORTFOLIO_FALLBACK_BODY).toContain('<role_and_objective>');
    expect(PORTFOLIO_FALLBACK_BODY).not.toContain('PATH A: DIRECT RESOLUTION');
    expect(PORTFOLIO_FALLBACK_BODY).not.toContain('PATH B: EXPERT DELEGATION');
    expect(PORTFOLIO_FALLBACK_BODY).not.toContain('transfer_to_finance_expertise');
  });

  it('keeps global operating rules without duplicating memory or heartbeat policy blocks', () => {
    expect(PORTFOLIO_FALLBACK_BODY).toContain('<global_operating_rules>');
    expect(PORTFOLIO_FALLBACK_BODY).toContain('Never fabricate facts');
    expect(PORTFOLIO_FALLBACK_BODY).toContain('<memory_rules>');
    expect(PORTFOLIO_FALLBACK_BODY).toContain('<heartbeat_rules>');
    // PORTFOLIO_FALLBACK_BODY uses USER section (not PROFILE) and includes ACTIVE_SKILL
    expect(PORTFOLIO_FALLBACK_BODY).toContain('USER:');
    expect(PORTFOLIO_FALLBACK_BODY).toContain('ACTIVE_SKILL:');
  });
});
