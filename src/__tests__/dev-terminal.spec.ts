import { afterEach, describe, expect, it, vi } from 'vitest';

describe('dev-terminal MongoDB env guard', () => {
  const originalMongoUri = process.env.MONGODB_CONNECTION_STRING;
  const originalDevTerminalUserId = process.env.DEV_TERMINAL_USER_ID;
  const originalSkillAuthoring = process.env.DEV_TERMINAL_SKILL_AUTHORING;

  afterEach(() => {
    if (originalMongoUri === undefined) {
      delete process.env.MONGODB_CONNECTION_STRING;
    } else {
      process.env.MONGODB_CONNECTION_STRING = originalMongoUri;
    }
    if (originalDevTerminalUserId === undefined) {
      delete process.env.DEV_TERMINAL_USER_ID;
    } else {
      process.env.DEV_TERMINAL_USER_ID = originalDevTerminalUserId;
    }
    if (originalSkillAuthoring === undefined) {
      delete process.env.DEV_TERMINAL_SKILL_AUTHORING;
    } else {
      process.env.DEV_TERMINAL_SKILL_AUTHORING = originalSkillAuthoring;
    }
    vi.resetModules();
    vi.doUnmock('dotenv/config');
  });

  it('throws when MONGODB_CONNECTION_STRING is not set', async () => {
    delete process.env.MONGODB_CONNECTION_STRING;
    vi.resetModules();

    const { assertDevTerminalImportAllowed } = await import('../presentation/cli/dev-terminalGuards.ts');

    expect(() => assertDevTerminalImportAllowed()).toThrow(
      'MONGODB_CONNECTION_STRING environment variable is required'
    );
  });

  it('builds an operator run context for skill authoring smoke tests', async () => {
    const { buildDevTerminalContext } = await import('../presentation/cli/devTerminalContext.ts');

    const ctx = buildDevTerminalContext({
      userId: '5511999999999',
      flags: { canManageSkills: true },
    });

    expect(ctx.flags?.canManageSkills).toBe(true);
  });

  it('accepts user ids from both "user <id>" and bare "<id>" command forms', async () => {
    process.env.MONGODB_CONNECTION_STRING = 'mongodb://localhost:27017/test';
    vi.resetModules();

    const { DevTerminal } = await import('../presentation/cli/dev-terminal.ts');
    const executeUserCommand = (DevTerminal.prototype as any).executeUserCommand as (
      this: Record<string, unknown>,
      rawCommand: string,
    ) => Promise<void>;

    const topLevelState: Record<string, unknown> = {
      currentUserId: 'initial-user',
      currentSessionId: 'sess-initial',
      ensureUserProvisioned: vi.fn().mockResolvedValue('sess-top-level'),
    };
    await executeUserCommand.call(topLevelState, 'user 5511999999999');

    expect(topLevelState.currentUserId).toBe('5511999999999');
    expect(topLevelState.currentSessionId).toBe('sess-top-level');

    const submenuState: Record<string, unknown> = {
      currentUserId: 'initial-user',
      currentSessionId: 'sess-initial',
      ensureUserProvisioned: vi.fn().mockResolvedValue('sess-submenu'),
    };
    await executeUserCommand.call(submenuState, '5511999999999');

    expect(submenuState.currentUserId).toBe('5511999999999');
    expect(submenuState.currentSessionId).toBe('sess-submenu');
  });

  it('generates non-phone-like dev terminal user ids when env override is absent', async () => {
    process.env.MONGODB_CONNECTION_STRING = 'mongodb://localhost:27017/test';
    delete process.env.DEV_TERMINAL_USER_ID;
    vi.resetModules();

    const { DevTerminal } = await import('../presentation/cli/dev-terminal.ts');
    const terminal = new DevTerminal() as unknown as {
      currentUserId: string;
      rl: { close: () => void };
    };
    const generatedId = terminal.currentUserId;
    terminal.rl.close();

    expect(generatedId).not.toMatch(/^\+?\d+$/);
  });

  it('forwards skill-authoring flags through the live dev-terminal message path', async () => {
    process.env.MONGODB_CONNECTION_STRING = 'mongodb://localhost:27017/test';
    process.env.DEV_TERMINAL_SKILL_AUTHORING = '1';
    vi.resetModules();

    const { DevTerminal } = await import('../presentation/cli/dev-terminal.ts');
    const processMessage = (DevTerminal.prototype as any).processMessage as (
      this: Record<string, unknown>,
      message: string,
    ) => Promise<void>;

    const whatsAppService = {
      processMessage: vi.fn().mockResolvedValue('ok'),
    };
    const collector = {
      recordMessage: vi.fn(),
      recordError: vi.fn(),
    };

    await processMessage.call(
      {
        currentUserId: '5511999999999',
        currentSessionId: 'sess-live',
        cache: {},
        whatsAppService,
        collector,
      },
      'criar uma skill'
    );

    expect(whatsAppService.processMessage).toHaveBeenCalledWith(
      'criar uma skill',
      '5511999999999',
      {},
      expect.stringMatching(/^dev-/),
      undefined,
      expect.objectContaining({
        runContext: expect.objectContaining({
          flags: expect.objectContaining({
            skillManagementDevMode: true,
          }),
          sessionId: 'sess-live',
        }),
      })
    );
  });
});
