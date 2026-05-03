import { describe, it, expect } from 'vitest';
import { AppRunContextSchema } from '../AppRunContext.js';
import { SUBSCRIPTION_PLANS, SUBSCRIPTION_STATUSES } from '../UserProfile.js';

/**
 * SSOT compliance: AppRunContext plan/status enums must derive from the shared
 * tuples in UserProfile.ts, not inline their own literals.
 *
 * These tests will fail if AppRunContext has its own copy of the plan or status
 * enums instead of importing and deriving from the shared source of truth.
 */
describe('AppRunContext SSOT compliance for plan/status enums', () => {
  describe('requestPlan enum derives from SUBSCRIPTION_PLANS', () => {
    it('accepts every value in SUBSCRIPTION_PLANS', () => {
      for (const plan of SUBSCRIPTION_PLANS) {
        const result = AppRunContextSchema.safeParse({
          userId: 'test-user',
          requestPlan: plan,
        });
        expect(result.success, `plan "${plan}" should be accepted`).toBe(true);
      }
    });

    it('accepts every SUBSCRIPTION_PLANS value in full context', () => {
      for (const plan of SUBSCRIPTION_PLANS) {
        const result = AppRunContextSchema.safeParse({
          userId: 'test-user',
          requestPlan: plan,
          requestPlanStatus: 'paid',
        });
        expect(result.success, `plan "${plan}" should be accepted in full context`).toBe(true);
      }
    });
  });

  describe('requestPlanStatus enum derives from SUBSCRIPTION_STATUSES', () => {
    it('accepts every value in SUBSCRIPTION_STATUSES', () => {
      for (const status of SUBSCRIPTION_STATUSES) {
        const result = AppRunContextSchema.safeParse({
          userId: 'test-user',
          requestPlanStatus: status,
        });
        expect(result.success, `status "${status}" should be accepted`).toBe(true);
      }
    });

    it('accepts every SUBSCRIPTION_STATUSES value in full context', () => {
      for (const status of SUBSCRIPTION_STATUSES) {
        const result = AppRunContextSchema.safeParse({
          userId: 'test-user',
          requestPlan: 'pro',
          requestPlanStatus: status,
        });
        expect(result.success, `status "${status}" should be accepted in full context`).toBe(true);
      }
    });
  });

  describe('no phantom values — reject values NOT in shared tuples', () => {
    it('rejects a phantom plan value not in SUBSCRIPTION_PLANS', () => {
      const result = AppRunContextSchema.safeParse({
        userId: 'test-user',
        requestPlan: 'phantom_tier',
      });
      expect(result.success).toBe(false);
    });

    it('rejects a phantom status value not in SUBSCRIPTION_STATUSES', () => {
      const result = AppRunContextSchema.safeParse({
        userId: 'test-user',
        requestPlanStatus: 'phantom_status',
      });
      expect(result.success).toBe(false);
    });
  });
});
