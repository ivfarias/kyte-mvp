import { describe, expect, it } from 'vitest';

import { ingestUserFileTool } from '../../../tools/files/ingestUserFile.tool.js';

type IngestUserFileInvoker = {
  invoke: (
    args: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<Record<string, unknown>>;
};

const invokableIngestUserFileTool = ingestUserFileTool as unknown as IngestUserFileInvoker;

describe('ingest_user_file tool schema', () => {
  const invoke = async (params: Record<string, unknown>, context: Record<string, unknown>) => {
    return invokableIngestUserFileTool.invoke({ context }, JSON.stringify(params));
  };

  it('rejects url mode at schema level', async () => {
    const result = await invoke(
      {
        mode: 'url',
        url: 'https://example.com/file.csv',
        sheet: null,
        delimiter: null,
        maxBytes: null,
      },
      { userId: 'merchant-1' }
    );

    expect(String(result)).toContain('InvalidToolInputError');
  });

  it('still supports latest_upload mode', async () => {
    const fakeParsed = { rows: [{ product: 'Cafe', qty: 3 }] };
    const cache = {
      get: () => fakeParsed,
      set: () => undefined,
    };

    const result = await invoke(
      {
        mode: 'latest_upload',
        sheet: null,
        delimiter: null,
        maxBytes: null,
      },
      { userId: 'merchant-1', cache }
    );

    expect(result.source).toBe('latest_upload');
    expect(result.parsed).toEqual(fakeParsed);
  });
});
