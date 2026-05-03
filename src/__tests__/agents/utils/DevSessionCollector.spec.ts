import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';

import { DevSessionCollector } from '../../../agents/utils/DevSessionCollector.js';

const MINIMAL_TURN = {
  requestId: 'req-1',
  locale: 'pt-BR',
  latestUserMessage: 'liste suas skills',
  deterministicRenderer: 'capability_report',
  activeBundles: ['core'],
  exposedToolNames: ['get_user_profile'],
  resolvedSkillIds: ['kai_capability_listing'],
  promptSource: 'local_shell',
  turnAnalysis: { primaryIntent: 'capability_listing' },
  runtimeSelection: { activeBundles: ['core'] },
} as const;

describe('DevSessionCollector', () => {
  it('writes runtime-turn artifacts as a dedicated JSON report', async () => {
    const collector = new DevSessionCollector();
    const sessionDir = await mkdtemp(path.join(tmpdir(), 'dev-session-collector-'));

    collector.recordRuntimeTurn({ ...MINIMAL_TURN });

    await collector.writeReports(sessionDir);

    const contents = await readFile(path.join(sessionDir, 'runtime-turns.json'), 'utf8');
    const parsed = JSON.parse(contents) as Array<{ requestId: string; deterministicRenderer: string }>;

    expect(parsed).toEqual([
      expect.objectContaining({
        requestId: 'req-1',
        deterministicRenderer: 'capability_report',
      }),
    ]);
  });

  it('completeRuntimeTurn persists modelInputSnapshot without [Circular] placeholders', async () => {
    const collector = new DevSessionCollector();
    const sessionDir = await mkdtemp(path.join(tmpdir(), 'dev-session-collector-'));

    collector.recordRuntimeTurn({ ...MINIMAL_TURN });
    collector.completeRuntimeTurn('req-1', {
      modelInputSnapshot: [
        { role: 'system', content: 'You are Kai' } as never,
        { role: 'user', content: [{ type: 'input_text', text: 'Hello' }] } as never,
      ],
    });

    await collector.writeReports(sessionDir);

    const contents = await readFile(path.join(sessionDir, 'runtime-turns.json'), 'utf8');
    const parsed = JSON.parse(contents) as Array<Record<string, unknown>>;

    expect(parsed[0].modelInputSnapshot).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'system' }),
        expect.objectContaining({ role: 'user' }),
      ])
    );
    expect(JSON.stringify(parsed[0].modelInputSnapshot)).not.toContain('[Circular]');
  });

  it('completeRuntimeTurn persists runError with name, message, and stack', async () => {
    const collector = new DevSessionCollector();
    const sessionDir = await mkdtemp(path.join(tmpdir(), 'dev-session-collector-'));

    collector.recordRuntimeTurn({ ...MINIMAL_TURN });
    collector.completeRuntimeTurn('req-1', {
      runError: {
        name: 'Error',
        message: '500 An error occurred while processing your request.',
        stack: 'Error: 500...\n    at Object.generate',
      },
    });

    await collector.writeReports(sessionDir);

    const contents = await readFile(path.join(sessionDir, 'runtime-turns.json'), 'utf8');
    const parsed = JSON.parse(contents) as Array<Record<string, unknown>>;

    expect(parsed[0].runError).toEqual(
      expect.objectContaining({
        name: 'Error',
        message: '500 An error occurred while processing your request.',
      })
    );
  });

  it('completeRuntimeTurn persists transientErrors when retry recovered after a 500', async () => {
    const collector = new DevSessionCollector();
    const sessionDir = await mkdtemp(path.join(tmpdir(), 'dev-session-collector-'));

    collector.recordRuntimeTurn({ ...MINIMAL_TURN });
    collector.completeRuntimeTurn('req-1', {
      transientErrors: [
        {
          name: 'Error',
          message: '500 An error occurred while processing your request.',
          stack: 'Error: 500...\n    at getResponseWithRetry',
        },
      ],
    });

    await collector.writeReports(sessionDir);

    const contents = await readFile(path.join(sessionDir, 'runtime-turns.json'), 'utf8');
    const parsed = JSON.parse(contents) as Array<Record<string, unknown>>;

    expect(parsed[0].runError).toBeUndefined();
    expect(parsed[0].transientErrors).toEqual([
      expect.objectContaining({
        name: 'Error',
        message: '500 An error occurred while processing your request.',
      }),
    ]);
  });
});
