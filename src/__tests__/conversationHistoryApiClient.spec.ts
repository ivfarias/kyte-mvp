import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { ConversationHistoryApiClient } from '../infrastructure/external/clients/conversation/ConversationHistoryApiClient.js';

type ConversationHttpClient = ConstructorParameters<typeof ConversationHistoryApiClient>[0];

const createClientWithRequest = (requestMock: ReturnType<typeof vi.fn>) => {
  return new ConversationHistoryApiClient({ request: requestMock } as unknown as ConversationHttpClient);
};

describe('ConversationHistoryApiClient', () => {
  it('sends agentType when creating new sessions', async () => {
    const request = vi.fn().mockResolvedValueOnce({ session_id: 'sid-123', messages: [] });
    const client = createClientWithRequest(request);

    const session = await client.createSession({ aid: 'aid', uid: 'uid', wid: 'wid' });

    expect(session.session_id).toBe('sid-123');
    expect(request).toHaveBeenCalledTimes(1);

    const createCall = request.mock.calls[0]?.[0];
    expect(createCall?.path).toBe('/create-conversation-session');
    expect(createCall?.body).toMatchObject({
      aid: 'aid',
      uid: 'uid',
      wid: 'wid',
      agentType: 'kai_whatsapp',
      creationDate: expect.any(String),
    });
    expect(createCall?.retries).toBe(0);
  });

  it('passes identifiers (including agentType) when finding sessions', async () => {
    const request = vi.fn().mockResolvedValueOnce({ sessions: [{ session_id: 'sid-321', messages: [] }] });
    const client = createClientWithRequest(request);

    const existing = await client.findLatestSession({ aid: 'aid', uid: 'uid', wid: 'wid' });

    expect(existing?.session_id).toBe('sid-321');
    expect(request).toHaveBeenCalledTimes(1);

    const listCall = request.mock.calls[0]?.[0];
    expect(listCall?.path).toBe('/list-conversation-sessions');
    expect(listCall?.query).toEqual({
      aid: 'aid',
      uid: 'uid',
      wid: 'wid',
      agentType: 'kai_whatsapp',
      limit: 1,
    });
  });

  it('falls back to unfiltered lookup when agentType filter returns no sessions', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ sessions: [] })
      .mockResolvedValueOnce({ sessions: [{ session_id: 'sid-999', messages: [] }] });
    const client = createClientWithRequest(request);

    const existing = await client.findLatestSession({ aid: 'aid', uid: 'uid', wid: 'wid' });

    expect(existing?.session_id).toBe('sid-999');
    expect(request).toHaveBeenCalledTimes(2);

    const firstCall = request.mock.calls[0]?.[0];
    expect(firstCall?.query).toEqual({
      aid: 'aid',
      uid: 'uid',
      wid: 'wid',
      agentType: 'kai_whatsapp',
      limit: 1,
    });

    const secondCall = request.mock.calls[1]?.[0];
    expect(secondCall?.query).toEqual({
      aid: 'aid',
      uid: 'uid',
      wid: 'wid',
      limit: 1,
    });
  });

  it('always uses the kai_whatsapp agentType when creating sessions', async () => {
    const request = vi.fn().mockResolvedValueOnce({ session_id: 'sid-abc', messages: [] });
    const client = createClientWithRequest(request);

    await client.createSession({ aid: 'aid', uid: 'uid', wid: 'wid' });

    const createCall = request.mock.calls[0]?.[0];
    expect(createCall?.body?.agentType).toBe('kai_whatsapp');
  });

  it('always filters sessions using the kai_whatsapp agentType', async () => {
    const request = vi.fn().mockResolvedValueOnce({ sessions: [{ session_id: 'sid-123', messages: [] }] });
    const client = createClientWithRequest(request);

    await client.findLatestSession({ aid: 'aid', uid: 'uid', wid: 'wid' });

    const listCall = request.mock.calls[0]?.[0];
    expect(listCall?.query?.agentType).toBe('kai_whatsapp');
  });

  it('uses snake_case when adding messages', async () => {
    const request = vi.fn().mockResolvedValue({ session_id: 'sid-123', messages: [] });
    const client = createClientWithRequest(request);

    const creationIso = '2025-01-01T00:00:00.000Z';
    await client.addMessages(
      'sid-123',
      [{ role: 'user', message: 'hello there', timestamp: creationIso }],
      creationIso,
      { aid: 'aid', uid: 'uid', wid: 'wid' }
    );

    expect(request).toHaveBeenCalledTimes(1);
    const addCall = request.mock.calls[0]?.[0];
    expect(addCall?.path).toBe('/add-conversation-message');
    expect(addCall?.body).toMatchObject({
      session_id: 'sid-123',
      aid: 'aid',
      uid: 'uid',
      wid: 'wid',
      agentType: 'kai_whatsapp',
      user_interaction: [{ role: 'user', message: 'hello there' }],
      creationDate: creationIso,
      creation_date: creationIso,
      start_date: creationIso,
      end_date: creationIso,
    });
    expect(addCall?.retries).toBe(0);
  });

  it('does not retry createSession on transport errors', async () => {
    const networkError = new Error('ECONNRESET');
    const request = vi.fn().mockRejectedValueOnce(networkError);
    const client = createClientWithRequest(request);

    await expect(client.createSession({ aid: 'aid', uid: 'uid', wid: 'wid' })).rejects.toThrow('ECONNRESET');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]?.retries).toBe(0);
  });

  it('does not retry addMessages on transport errors', async () => {
    const networkError = new Error('ECONNRESET');
    const request = vi.fn().mockRejectedValueOnce(networkError);
    const client = createClientWithRequest(request);
    const creationIso = '2025-01-01T00:00:00.000Z';

    await expect(
      client.addMessages(
        'sid-123',
        [{ role: 'user', message: 'hello there', timestamp: creationIso }],
        creationIso,
        { aid: 'aid', uid: 'uid', wid: 'wid' }
      )
    ).rejects.toThrow('ECONNRESET');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]?.retries).toBe(0);
  });

  it('sets noRetryStatuses for updateTitle non-transient 4xx errors', async () => {
    const request = vi.fn().mockResolvedValueOnce({});
    const client = createClientWithRequest(request);

    await client.updateTitle('sid-1', 'Title');

    const call = request.mock.calls[0]?.[0];
    expect(call).toMatchObject({
      method: 'PUT',
      path: '/update-conversation-title',
      noRetryStatuses: [400, 404],
    });
  });

  it('sets noRetryStatuses for listSessions bad request responses', async () => {
    const request = vi.fn().mockResolvedValueOnce({ sessions: [] });
    const client = createClientWithRequest(request);

    await client.listSessions({ aid: 'aid', uid: 'uid', wid: 'wid' });

    const call = request.mock.calls[0]?.[0];
    expect(call).toMatchObject({
      method: 'GET',
      path: '/list-conversation-sessions',
      noRetryStatuses: [400],
    });
  });

  it('updateTitle has a TODO comment documenting its dead-code status (DEF-5-001)', async () => {
    const sourcePath = resolve(__dirname, '../infrastructure/external/clients/conversation/ConversationHistoryApiClient.ts');
    const source = readFileSync(sourcePath, 'utf-8');
    const updateTitleIndex = source.indexOf('async updateTitle');
    expect(updateTitleIndex).toBeGreaterThan(-1);

    // The TODO must appear before the method definition
    const todoMarker = 'TODO(DEF-5-001)';
    const todoIndex = source.lastIndexOf(todoMarker, updateTitleIndex);
    expect(todoIndex).toBeGreaterThan(-1);

    // The comment must mention no production call sites
    const commentSlice = source.slice(todoIndex, updateTitleIndex);
    expect(commentSlice).toContain('no production call sites');
  });

  it('returns an empty session when the Conversation API responds with 404', async () => {
    const notFound = Object.assign(new Error('HTTP 404 Not Found'), { status: 404 });
    const request = vi.fn().mockRejectedValueOnce(notFound);
    const client = createClientWithRequest(request);

    const session = await client.getSession('sid-missing');

    expect(session).toEqual({ session_id: 'sid-missing', messages: [] });
    const call = request.mock.calls[0]?.[0];
    expect(call).toMatchObject({
      path: '/conversation-session',
      query: { session_id: 'sid-missing' },
      retries: 0,
      silentStatuses: [404],
    });
  });
});
