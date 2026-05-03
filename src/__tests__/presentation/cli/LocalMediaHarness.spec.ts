import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalMediaHarness } from '../../../presentation/cli/LocalMediaHarness.js';
import type OpenAI from 'openai';

// Mock OpenAI responses for describeImage flow
function mockDescribeImageResponse(text: string) {
  return {
    id: 'resp_123',
    output_text: text,
    output: [],
    model: 'gpt-4o',
    trace_id: 'trace_123',
  };
}
describe('LocalMediaHarness integration with extractResponseText', () => {
  let harness: LocalMediaHarness;
  let mockOpenAI: Partial<OpenAI>;
  let tempDir: string;
  let imagePath: string;

  beforeEach(async () => {
    mockOpenAI = {
      responses: {
        create: vi.fn().mockResolvedValue(mockDescribeImageResponse('test output')),
      } as any,
      audio: {
        transcriptions: {
          create: vi.fn().mockResolvedValue({ text: 'transcribed text' }),
        } as any,
      } as any,
    };
    harness = new LocalMediaHarness(mockOpenAI as OpenAI);
    tempDir = await mkdtemp(path.join(tmpdir(), 'local-media-harness-'));
    imagePath = path.join(tempDir, 'test.jpg');
    await writeFile(imagePath, Buffer.from('fake-image-data'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('uses extractResponseText for describeImage output', async () => {
    const result = await harness.process(imagePath, {
      mode: 'vision',
      prompt: 'describe',
    });

    expect(result.text).toBe('test output');
    expect(mockOpenAI.responses!.create).toHaveBeenCalled();
  });

  it('handles output_text from OpenAI responses correctly', async () => {
    (mockOpenAI.responses!.create as any).mockResolvedValueOnce({
      output_text: 'direct text output',
      output: [],
    });

    const result = await harness.process(imagePath, { mode: 'vision' });

    expect(result.text).toBe('direct text output');
  });

  it('handles nested output structure when output_text absent', async () => {
    (mockOpenAI.responses!.create as any).mockResolvedValueOnce({
      output: [
        {
          content: [{ text: { value: 'nested text value' } }],
        },
      ],
    });

    const result = await harness.process(imagePath, { mode: 'vision' });

    expect(result.text).toBe('nested text value');
  });

  it('prefers output_text over nested output', async () => {
    (mockOpenAI.responses!.create as any).mockResolvedValueOnce({
      output_text: 'priority text',
      output: [
        {
          content: [{ text: { value: 'secondary text' } }],
        },
      ],
    });

    const result = await harness.process(imagePath, { mode: 'vision' });

    expect(result.text).toBe('priority text');
  });
});
