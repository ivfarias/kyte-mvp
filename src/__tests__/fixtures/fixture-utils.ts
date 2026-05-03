import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { RuntimeTurnFixtureSchema, type RuntimeTurnFixture } from './runtime-turn.schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APPROVED_DIR = path.join(__dirname, 'approved');

export function loadApprovedFixture(name: string): RuntimeTurnFixture | null {
  const p = path.join(APPROVED_DIR, `${name}.json`);
  if (!existsSync(p)) return null;
  return RuntimeTurnFixtureSchema.parse(JSON.parse(readFileSync(p, 'utf8')));
}

export function saveApprovedFixture(name: string, fixture: RuntimeTurnFixture): void {
  mkdirSync(APPROVED_DIR, { recursive: true });
  const { at: _at, ...fixtureWithoutTimestamp } = fixture;
  writeFileSync(
    path.join(APPROVED_DIR, `${name}.json`),
    JSON.stringify(fixtureWithoutTimestamp, null, 2) + '\n',
    'utf8'
  );
}

export function diffFixtures(
  approved: RuntimeTurnFixture,
  actual: RuntimeTurnFixture
): string[] {
  const diffs: string[] = [];
  const allKeys = new Set([
    ...Object.keys(approved),
    ...Object.keys(actual),
  ]) as Set<keyof RuntimeTurnFixture>;

  for (const key of allKeys) {
    // Skip volatile timestamp field — it differs on every run by design
    if (key === 'at') continue;
    const a = JSON.stringify(approved[key] ?? null);
    const b = JSON.stringify(actual[key] ?? null);
    if (a !== b) {
      diffs.push(`${key}:\n  expected: ${a}\n  actual:   ${b}`);
    }
  }
  return diffs;
}

/**
 * UPDATE_FIXTURES=1 pnpm test → approves all current outputs as new baselines.
 * Without the env var, divergence from approved fixtures fails the test.
 */
export function assertMatchesApproved(name: string, actual: RuntimeTurnFixture): void {
  if (process.env['UPDATE_FIXTURES'] === '1') {
    saveApprovedFixture(name, actual);
    return;
  }
  const approved = loadApprovedFixture(name);
  if (!approved) {
    throw new Error(
      `No approved fixture for "${name}". Run UPDATE_FIXTURES=1 pnpm test to approve.`
    );
  }
  const diffs = diffFixtures(approved, actual);
  if (diffs.length > 0) {
    throw new Error(
      `Fixture "${name}" diverged from approved:\n${diffs.map((d) => `  - ${d}`).join('\n')}\n\nRun UPDATE_FIXTURES=1 pnpm test to update approved fixtures.`
    );
  }
}
