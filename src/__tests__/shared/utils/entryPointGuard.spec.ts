import { describe, expect, it } from 'vitest';
import { fileURLToPath, pathToFileURL } from 'url';
import { resolve } from 'path';

/**
 * Tests the entry point guard pattern used in server.ts and dev-terminal.ts.
 * Current pattern: import.meta.url === `file://${process.argv[1]}`
 * Fixed pattern:  fileURLToPath(import.meta.url) === resolve(process.argv[1])
 */
describe('entry point guard: path with spaces', () => {
  const pathWithSpaces = '/Users/test user/my project/src/server.ts';
  const metaUrl = pathToFileURL(pathWithSpaces).href;

  it('BROKEN: string concatenation fails on paths with spaces', () => {
    const brokenComparison = metaUrl === `file://${pathWithSpaces}`;
    expect(brokenComparison).toBe(false);
  });

  it('FIXED: fileURLToPath resolves URL-encoded paths correctly', () => {
    const fixedComparison = fileURLToPath(metaUrl) === resolve(pathWithSpaces);
    expect(fixedComparison).toBe(true);
  });

  it('FIXED: pathToFileURL round-trips correctly', () => {
    const fixedComparison = metaUrl === pathToFileURL(pathWithSpaces).href;
    expect(fixedComparison).toBe(true);
  });

  it('works for normal paths without spaces', () => {
    const normalPath = '/Users/dev/project/src/server.ts';
    const normalUrl = pathToFileURL(normalPath).href;
    expect(fileURLToPath(normalUrl) === resolve(normalPath)).toBe(true);
  });
});
