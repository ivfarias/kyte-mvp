import { describe, expect, it } from 'vitest';

import { validateIdentity } from '../../../shared/utils/validation/contextValidator.js';

describe('contextValidator.validateIdentity', () => {
  it('passes with a valid IdentityContext', () => {
    const validated = validateIdentity({
      wid: '5511991604758',
      aid: 'ZCbY4s4BpUcMPj',
      uid: 'RxX4CfHg8XSYYH84jbFwOoV8ONw2',
    });

    expect(validated.wid).toBe('5511991604758');
    expect(validated.aid).toBe('ZCbY4s4BpUcMPj');
    expect(validated.uid).toBe('RxX4CfHg8XSYYH84jbFwOoV8ONw2');
  });

  it('throws when wid is missing', () => {
    expect(() => validateIdentity({ aid: 'ZCbY4s4BpUcMPj' })).toThrow(
      'WhatsApp ID (wid) is required in context.'
    );
  });
});
