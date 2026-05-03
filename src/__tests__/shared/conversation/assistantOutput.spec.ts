import { describe, expect, it } from 'vitest';
import * as assistantOutput from '../../../shared/conversation/assistantOutput.js';

describe('assistantOutput exports', () => {
  it('does not export updateLastAssistantMessage (dead code removed)', () => {
    expect('updateLastAssistantMessage' in assistantOutput).toBe(false);
  });

  it('exports composeAssistantFinalMessage', () => {
    expect(typeof assistantOutput.composeAssistantFinalMessage).toBe('function');
  });

  it('does not export stripSandboxLinks (module-internal)', () => {
    expect('stripSandboxLinks' in assistantOutput).toBe(false);
  });
});
