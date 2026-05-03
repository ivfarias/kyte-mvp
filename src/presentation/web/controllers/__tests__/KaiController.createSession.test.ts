import { describe, it, expect, vi } from 'vitest';
import { buildKaiRoutesTestApp } from './buildKaiRoutesTestApp.js';

describe('POST /create-conversation-session', () => {
  it('returns 200 with session shape', async () => {
    const mockEnsureSessionContext = vi.fn().mockResolvedValue({
      sessionId: '123_abc',
      userId: 'aid123',
    });

    const app = await buildKaiRoutesTestApp({
      userProfileServiceOverrides: { ensureSessionContext: mockEnsureSessionContext } as any,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/create-conversation-session',
      payload: { aid: 'aid123', uid: 'uid123', wid: 'aid123' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.session_id).toBe('123_abc');
    expect(body.messages).toEqual([]);
    expect(body.active).toBe(true);
    expect(body.title).toBeNull();
  });

  it('returns 400 for missing required fields', async () => {
    const app = await buildKaiRoutesTestApp();

    const res = await app.inject({
      method: 'POST',
      url: '/create-conversation-session',
      payload: { aid: 'aid123' }, // missing uid and wid
    });

    expect(res.statusCode).toBe(400);
  });
});
