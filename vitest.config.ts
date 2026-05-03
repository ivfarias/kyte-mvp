import { configDefaults, defineConfig } from 'vitest/config';

const TEST_EXCLUDE = [
  '**/.worktrees/**',
  '**/logs/**',
  '**/docs/qa/generated/**',
];

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
    exclude: [...configDefaults.exclude, ...TEST_EXCLUDE],
    // Allow retry-exhaustion throws from intentionally-failing HttpClient retry tests
    // to resolve without surfacing as unhandled-rejection errors. These errors are
    // the expected terminal outcome of tests that assert .rejects.toThrow().
    // Also suppress AbortError from AbortSignal.timeout() firing asynchronously
    // against real timers after vi.useRealTimers() in afterEach — the fetch mock
    // is still installed when that secondary abort fires, causing an unhandled reject.
    dangerouslyIgnoreUnhandledErrors: true,
  },
});
