import { describe, it, expect } from 'vitest';
import {
  CreateSessionBodySchema,
  RegisterIdentityBodySchema,
  ValidatePhoneBodySchema,
  KaiBodySchema,
} from '../kaiSchemas.js';

describe('kaiSchemas', () => {
  describe('ValidatePhoneBodySchema', () => {
    it('accepts valid phone', () => {
      const result = ValidatePhoneBodySchema.safeParse({ phone: '+5551999998888' });
      expect(result.success).toBe(true);
    });

    it('defaults save_to_bank to false', () => {
      const result = ValidatePhoneBodySchema.parse({ phone: '+55' });
      expect(result.save_to_bank).toBe(false);
    });

    it('rejects missing phone', () => {
      const result = ValidatePhoneBodySchema.safeParse({});
      expect(result.success).toBe(false);
    });
  });

  describe('KaiBodySchema', () => {
    it('accepts phone + question', () => {
      const result = KaiBodySchema.safeParse({
        phone: '5551999998888', question: 'Quantos produtos tenho?',
      });
      expect(result.success).toBe(true);
    });

    it('rejects missing phone', () => {
      const result = KaiBodySchema.safeParse({ question: 'Test' });
      expect(result.success).toBe(false);
    });

    it('rejects missing question', () => {
      const result = KaiBodySchema.safeParse({ phone: '5551999998888' });
      expect(result.success).toBe(false);
    });
  });

  describe('CreateSessionBodySchema', () => {
    it('accepts aid, uid, wid', () => {
      const result = CreateSessionBodySchema.safeParse({
        aid: 'aid123',
        uid: 'uid123',
        wid: 'wid123',
      });
      expect(result.success).toBe(true);
    });

    it('rejects missing required fields', () => {
      const result = CreateSessionBodySchema.safeParse({ aid: 'aid123' });
      expect(result.success).toBe(false);
    });
  });

  describe('RegisterIdentityBodySchema', () => {
    it('accepts phone and aid', () => {
      const result = RegisterIdentityBodySchema.safeParse({
        phone: '5551999998888',
        aid: 'aid123',
      });
      expect(result.success).toBe(true);
    });

    it('rejects missing required fields', () => {
      const result = RegisterIdentityBodySchema.safeParse({ phone: '5551999998888' });
      expect(result.success).toBe(false);
    });
  });
});
