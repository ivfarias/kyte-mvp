import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { PORTFOLIO_FALLBACK_BODY } from '../../agents/prompts/portfolio.js';
import { extractSection } from '../helpers/promptTestUtils.js';

const MD_PATH = resolve(
  __dirname,
  '../../agents/prompts/content/whatsapp.portfolio.instructions.md'
);

function readMarkdownBody(): string {
  const raw = readFileSync(MD_PATH, 'utf-8');
  // Strip YAML frontmatter (--- ... ---)
  const withoutFrontmatter = raw.replace(/^---\n[\s\S]*?\n---\n/, '');
  // Strip the template variables line — the fallback has its own
  return withoutFrontmatter.trim();
}

function normalizeForComparison(text: string): string {
  return text
    .replaceAll('{{langLine}}', '')
    .replaceAll('{{RECOMMENDED_PROMPT_PREFIX}}', '')
    .replaceAll(/\r\n/g, '\n')
    .trim();
}

describe('Fallback prompt parity with markdown source', () => {
  const mdBody = normalizeForComparison(readMarkdownBody());
  const fallbackBody = normalizeForComparison(PORTFOLIO_FALLBACK_BODY);

  const sections = [
    'role_and_objective',
    'contract_interpretation',
    'priority_resolution',
    'truth_and_evidence_resolution',
    'global_operating_rules',
    'merchant_context_discipline',
    'tool_use_discipline',
    'channel_and_output_discipline',
    'general_turn_behavior',
    'memory_rules',
    'heartbeat_rules',
  ];

  for (const section of sections) {
    it(`${section} matches markdown source`, () => {
      const mdSection = extractSection(mdBody, section);
      const fbSection = extractSection(fallbackBody, section);

      expect(mdSection).not.toBeNull();
      expect(fbSection).not.toBeNull();
      expect(fbSection).toBe(mdSection);
    });
  }
});
