import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { BuiltinSkillBehavior, ResolvedBuiltinSkill, ResolvedSkill } from '../skills/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.join(__dirname, 'content');


function buildMandateCache(dir: string, relativeDir = ''): Map<string, string> {
  const cache = new Map<string, string>();

  if (!existsSync(dir)) return cache;

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relativePath = path.posix.join(relativeDir, entry.name);
    const absolutePath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      for (const [nestedPath, content] of buildMandateCache(absolutePath, relativePath)) {
        cache.set(nestedPath, content);
      }
      continue;
    }

    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const raw = readFileSync(absolutePath, 'utf8');
    const body = raw.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
    cache.set(relativePath, body);
  }

  return cache;
}

// Mandate files are loaded once at module initialization (eager caching),
// matching the other contract builders and avoiding per-turn filesystem reads.
const contentMandateCache = buildMandateCache(CONTENT_DIR);

// Specialist skill mandates live in src/agents/skills/ and reference themselves by
// project-relative path (e.g. 'src/agents/skills/builtin/specialists/operations/mandate.md').
// Merge those into the same cache so loadMandateForBuiltin resolves them correctly.
const skillsMandateCache = buildMandateCache(
  path.join(__dirname, '..', 'skills'),
  'src/agents/skills'
);
for (const [k, v] of skillsMandateCache) {
  contentMandateCache.set(k, v);
}

const USER_SKILL_POLICY = contentMandateCache.get('user-skill-policy.mandate.md') ?? '';

function loadMandateForBuiltin(mandateFile: string | undefined): string {
  if (!mandateFile) return '';
  return contentMandateCache.get(mandateFile) ?? '';
}


function buildBuiltinSkillBehaviorLines(behavior: BuiltinSkillBehavior | undefined): string[] {
  if (!behavior) return [];

  return [
    behavior.goal ? `skill_goal=${behavior.goal}` : null,
    behavior.questionPolicy ? `question_policy=${behavior.questionPolicy}` : null,
    behavior.toolPolicy ? `tool_policy=${behavior.toolPolicy}` : null,
  ].filter((line): line is string => line !== null);
}

function isResolvedBuiltinSkill(skill: ResolvedSkill): skill is ResolvedBuiltinSkill {
  return skill.source === 'builtin';
}

function buildSkillBlock(skill: ResolvedSkill): string {
  const isInternal = isResolvedBuiltinSkill(skill) && skill.userFacing === false;
  const lines = [
    `skill_id=${skill.id}`,
    `skill_name=${skill.name}`,
    ...(isInternal ? [`user_facing=false`] : []),
    `activation_conditions=${skill.activationConditions ?? ''}`,
    `trigger_semantics=${skill.triggerSemantics ?? ''}`,
    `allowed_tools=${skill.allowedTools.join('|') || 'none'}`,
    ...(isResolvedBuiltinSkill(skill)
      ? buildBuiltinSkillBehaviorLines(skill.behavior)
      : []),
    // Rules belong exclusively to ACTIVE_SKILL for builtins, and to the catalog for user skills.
    // Builtin rules (e.g. "focus on low-cost content...") are high-cardinality prose that
    // would bloat the catalog and dilute catalog vs overlay clarity.
  ];

  return lines.join('\n');
}

export function buildSkillsContract(input: {
  skills: readonly ResolvedSkill[] | null | undefined;
}): string {
  if (!input.skills?.length) return '';

  const hasUserSkills = input.skills.some((s) => s.source === 'user');
  const policyBlock = hasUserSkills && USER_SKILL_POLICY
    ? `<policy>\n${USER_SKILL_POLICY}\n</policy>\n\n`
    : '';

  const skillBlocks = input.skills.map((skill) => buildSkillBlock(skill)).join('\n\n');

  return policyBlock + skillBlocks;
}

/**
 * Builds the ACTIVE_SKILL directive overlay for exactly one primary resolved skill.
 * The primary skill is the highest-priority one from the resolved skills list.
 * This function selects it and renders its full directive payload:
 * - Builtin skills: load mandateFile and render the full directive prose
 * - User skills: render the full rules list
 */
export function buildActiveSkillContract(input: {
  skills: readonly ResolvedSkill[] | null | undefined;
}): string {
  if (!input.skills?.length) return '';

  const primary = input.skills[0];
  const lines = [`skill_id=${primary.id}`, `skill_name=${primary.name}`];

  if (isResolvedBuiltinSkill(primary)) {
    const mandate = loadMandateForBuiltin(primary.mandateFile);
    if (mandate) {
      if (primary.behavior?.goal) lines.push(`skill_goal=${primary.behavior.goal}`);
      lines.push(`allowed_tools=${primary.allowedTools.join('|')}`);
      lines.push(`<directives>\n${mandate}\n</directives>`);
    }
  } else {
    lines.push(`source=user`);
    lines.push(`allowed_tools=${primary.allowedTools.join('|') || 'none'}`);
    for (const rule of primary.rules) {
      lines.push(`skill_rule=${rule}`);
    }
  }

  return lines.join('\n');
}
