import { describe, expect, it } from 'vitest';
import { isRetryableRunError } from '../../agents/PortfolioAgent.js';

describe('isRetryableRunError', () => {
  it('returns true when err.status === 500', () => {
    const error = { status: 500, message: 'Internal Server Error' };
    expect(isRetryableRunError(error)).toBe(true);
  });

  it('returns true when message includes "500" but status is undefined', () => {
    const error = { message: 'Server error 500 occurred' };
    expect(isRetryableRunError(error)).toBe(true);
  });

  it('returns true for err with status:500 AND message containing "500"', () => {
    const error = { status: 500, message: 'Internal server error: 500' };
    expect(isRetryableRunError(error)).toBe(true);
  });

  it('returns false when neither status 500 nor message contains "500"', () => {
    const error = { status: 400, message: 'Bad Request' };
    expect(isRetryableRunError(error)).toBe(false);
  });

  it('returns false for null', () => {
    expect(isRetryableRunError(null)).toBe(false);
  });

  it('returns false for undefined', () => {
    expect(isRetryableRunError(undefined)).toBe(false);
  });

  it('returns false when status is 400', () => {
    const error = { status: 400, message: 'Bad Request' };
    expect(isRetryableRunError(error)).toBe(false);
  });

  it('returns false when status is 404', () => {
    const error = { status: 404, message: 'Not Found' };
    expect(isRetryableRunError(error)).toBe(false);
  });

  it('returns false when message is "timeout occurred on port 5000"', () => {
    const error = new Error('timeout occurred on port 5000');
    expect(isRetryableRunError(error)).toBe(false);
  });
});
