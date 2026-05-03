import { describe, expect, it, vi } from 'vitest';

import { handleUnhandledRejection, server } from '../server.js';
import { serverLogger } from '../shared/utils/logging.js';

describe('server unhandledRejection behavior', () => {
  it('keeps test runs quiet while avoiding graceful shutdown', () => {
    const errorSpy = vi.spyOn(serverLogger, 'error').mockImplementation(() => undefined);
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    handleUnhandledRejection('boom', Promise.resolve());

    expect(errorSpy).not.toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();

    errorSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it('keeps server health endpoint available after unhandled rejection', async () => {
    const responseBefore = await server.inject({ method: 'GET', url: '/health' });
    expect(responseBefore.statusCode).toBe(200);

    handleUnhandledRejection(new Error('fail'), Promise.resolve());

    const responseAfter = await server.inject({ method: 'GET', url: '/health' });
    expect(responseAfter.statusCode).toBe(200);
    expect(responseAfter.json()).toMatchObject({ status: 'ok' });
  });
});
