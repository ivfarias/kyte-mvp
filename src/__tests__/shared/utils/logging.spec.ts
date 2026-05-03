import { describe, expect, it, vi, afterEach } from 'vitest';
import { createLogger } from '../../../shared/utils/logging.js';

describe('createLogger suppressInTest option', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  // Use DEBUG level to bypass the threshold issue
  const DEBUG_LOGGER_OPTIONS = { suppressInTest: true, logLevel: 'DEBUG' as const };
  const DEBUG_LOGGER_OPTIONS_OFF = { suppressInTest: false, logLevel: 'DEBUG' as const };

  it('suppresses info output when suppressInTest=true and NODE_ENV=test', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { ...DEBUG_LOGGER_OPTIONS, outputFn });
    logger.info('suppressed message');
    expect(outputFn).not.toHaveBeenCalled();
  });

  it('suppresses warn output when suppressInTest=true and NODE_ENV=test', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { ...DEBUG_LOGGER_OPTIONS, outputFn });
    logger.warn('suppressed warning');
    expect(outputFn).not.toHaveBeenCalled();
  });

  it('suppresses error output when suppressInTest=true and NODE_ENV=test', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { ...DEBUG_LOGGER_OPTIONS, outputFn });
    logger.error('suppressed error');
    expect(outputFn).not.toHaveBeenCalled();
  });

  it('suppresses debug output when suppressInTest=true and NODE_ENV=test', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { ...DEBUG_LOGGER_OPTIONS, outputFn });
    logger.debug('suppressed debug');
    expect(outputFn).not.toHaveBeenCalled();
  });

  it('produces output when NODE_ENV=development even with suppressInTest=true', () => {
    process.env.NODE_ENV = 'development';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { ...DEBUG_LOGGER_OPTIONS, outputFn });
    logger.info('not suppressed');
    expect(outputFn).toHaveBeenCalledTimes(1);
  });

  it('produces output when suppressInTest=false even in test env', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { ...DEBUG_LOGGER_OPTIONS_OFF, outputFn });
    logger.info('not suppressed');
    expect(outputFn).toHaveBeenCalledTimes(1);
  });

  it('backward compatible: no options still produces output in test env', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { logLevel: 'DEBUG' as const, outputFn });
    logger.info('backward compatible');
    expect(outputFn).toHaveBeenCalledTimes(1);
  });

  it('outputFn receives correct log level in context', () => {
    process.env.NODE_ENV = 'test';
    const outputFn = vi.fn();
    const logger = createLogger('TestSvc', { suppressInTest: false, logLevel: 'DEBUG' as const, outputFn });
    logger.error('test error');
    expect(outputFn).toHaveBeenCalledTimes(1);
    const entry = outputFn.mock.calls[0][0];
    expect(entry.level).toBe('ERROR');
  });
});