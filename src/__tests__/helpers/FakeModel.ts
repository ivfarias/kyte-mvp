import type { Model, ModelRequest, ModelResponse } from '@openai/agents-core';

/** Deterministic fake model — returns a fixed response without API calls. */
export class FakeModel implements Model {
  callCount = 0;

  constructor(private readonly response: string = 'fake model response') {}

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async getResponse(_request: ModelRequest): Promise<ModelResponse> {
    this.callCount++;
    return {
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      output: [
        {
          type: 'message' as const,
          role: 'assistant' as const,
          status: 'completed' as const,
          content: [{ type: 'output_text' as const, text: this.response }],
        },
      ],
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async *getStreamedResponse(_request: ModelRequest): AsyncIterable<never> {
    // Streaming not needed for acceptance tests — yield nothing.
  }
}
