import { describe, expect, it } from 'vitest';
import { extractResponseText } from '../../../shared/utils/openaiResponse.js';

describe('extractResponseText', () => {
  it('returns output_text when present and non-empty', () => {
    const payload = { output_text: 'hello world' };
    expect(extractResponseText(payload)).toBe('hello world');
  });

  it('returns output_text trimmed', () => {
    const payload = { output_text: '  hello  ' };
    expect(extractResponseText(payload)).toBe('hello');
  });

  it('returns nested output[0].content[0].text.value when output_text absent', () => {
    const payload = {
      output: [
        {
          content: [
            { text: { value: 'nested response' } }
          ]
        }
      ]
    };
    expect(extractResponseText(payload)).toBe('nested response');
  });

  it('returns nested value trimmed', () => {
    const payload = {
      output: [
        {
          content: [
            { text: { value: '  trimmed nested  ' } }
          ]
        }
      ]
    };
    expect(extractResponseText(payload)).toBe('trimmed nested');
  });

  it('prefers output_text over nested output', () => {
    const payload = {
      output_text: 'direct',
      output: [
        {
          content: [
            { text: { value: 'nested' } }
          ]
        }
      ]
    };
    expect(extractResponseText(payload)).toBe('direct');
  });

  it('returns empty string when both paths are absent', () => {
    const payload = {};
    expect(extractResponseText(payload)).toBe('');
  });

  it('returns empty string when output_text is empty string', () => {
    const payload = { output_text: '' };
    expect(extractResponseText(payload)).toBe('');
  });

  it('returns empty string when nested text.value is empty', () => {
    const payload = {
      output: [
        {
          content: [
            { text: { value: '' } }
          ]
        }
      ]
    };
    expect(extractResponseText(payload)).toBe('');
  });

  it('returns empty string when nested structure is missing', () => {
    const payload = { output: [{}] };
    expect(extractResponseText(payload)).toBe('');
  });

  it('handles non-string output_text gracefully', () => {
    const payload = { output_text: 123 };
    expect(extractResponseText(payload)).toBe('123');
  });

  it('handles malformed nested structure without throwing', () => {
    const payload = {
      output_text: null,
      output: [{ content: null }]
    };
    expect(extractResponseText(payload)).toBe('');
  });
});