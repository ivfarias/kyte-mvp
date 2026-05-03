import { describe, it, expect } from 'vitest';
import { AppRunContextSchema } from '../AppRunContext.js';

describe('AppRunContext requestPlan fields', () => {
  it('accepts requestPlan and requestPlanStatus as optional fields', () => {
    const result = AppRunContextSchema.safeParse({
      userId: '+5551999998888',
      requestPlan: 'pro',
      requestPlanStatus: 'paid',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.requestPlan).toBe('pro');
      expect(result.data.requestPlanStatus).toBe('paid');
    }
  });

  it('accepts context without requestPlan', () => {
    const result = AppRunContextSchema.safeParse({ userId: '+5551999998888' });
    expect(result.success).toBe(true);
  });

  it('rejects invalid requestPlan value', () => {
    const result = AppRunContextSchema.safeParse({
      userId: '+5551999998888',
      requestPlan: 'diamond',
    });
    expect(result.success).toBe(false);
  });

  it('rejects wire aliases "complete" and "unknown" - only canonical plans accepted', () => {
    for (const plan of ['complete', 'unknown']) {
      const result = AppRunContextSchema.safeParse({
        userId: '+5551999998888',
        requestPlan: plan,
      });
      expect(result.success).toBe(false);
    }
  });

  it('rejects wire alias "active" - only canonical statuses accepted', () => {
    const result = AppRunContextSchema.safeParse({
      userId: '+5551999998888',
      requestPlanStatus: 'active',
    });
    expect(result.success).toBe(false);
  });

  it('accepts canonical status "tolerance"', () => {
    const result = AppRunContextSchema.safeParse({
      userId: '+5551999998888',
      requestPlanStatus: 'tolerance',
    });
    expect(result.success).toBe(true);
  });
});
