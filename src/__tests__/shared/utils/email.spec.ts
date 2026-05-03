import { describe, expect, it } from 'vitest';
import { extractEmail, isValidEmail, EmailSchema, normalizeEmail } from '../../../shared/utils/email.js';

describe('email utilities', () => {
  describe('normalizeEmail', () => {
    it('should convert to lowercase', () => {
      expect(normalizeEmail('User@Example.COM')).toBe('user@example.com');
    });

    it('should trim whitespace', () => {
      expect(normalizeEmail('  user@example.com  ')).toBe('user@example.com');
    });

    it('should handle already normalized email', () => {
      expect(normalizeEmail('user@example.com')).toBe('user@example.com');
    });

    it('should trim and lowercase together', () => {
      expect(normalizeEmail('  User@Example.COM  ')).toBe('user@example.com');
    });
  });

  describe('extractEmail', () => {
    describe('valid emails', () => {
      it('should extract simple email', () => {
        expect(extractEmail('user@example.com')).toBe('user@example.com');
      });

      it('should extract an email embedded in a short natural language reply', () => {
        expect(extractEmail('Tente agora com user@example.com')).toBe('user@example.com');
      });

      it('should extract and normalize an embedded email with mixed case', () => {
        expect(extractEmail('Tente agora com User@Example.COM')).toBe('user@example.com');
      });

      it('should extract email with dots', () => {
        expect(extractEmail('john.doe@example.com')).toBe('john.doe@example.com');
      });

      it('should extract email with plus sign', () => {
        expect(extractEmail('user+tag@example.com')).toBe('user+tag@example.com');
      });

      it('should extract email with numbers', () => {
        expect(extractEmail('user123@example456.com')).toBe('user123@example456.com');
      });

      it('should extract email with subdomain', () => {
        expect(extractEmail('user@mail.example.com')).toBe('user@mail.example.com');
      });

      it('should extract email with hyphens', () => {
        expect(extractEmail('user@my-company.co.uk')).toBe('user@my-company.co.uk');
      });

      it('should trim whitespace', () => {
        expect(extractEmail('  user@example.com  ')).toBe('user@example.com');
      });

      it('should handle email with newline', () => {
        expect(extractEmail('user@example.com\n')).toBe('user@example.com');
      });

      it('should normalize case', () => {
        expect(extractEmail('User@Example.COM')).toBe('user@example.com');
      });
    });

    describe('edge cases from KAI-011', () => {
      it('should reject email without TLD', () => {
        expect(extractEmail('test@example')).toBeNull();
      });

      it('should reject malformed email', () => {
        expect(extractEmail('not-an-email')).toBeNull();
      });

      it('should reject email-like text without @', () => {
        expect(extractEmail('user.example.com')).toBeNull();
      });

      it('should reject empty string', () => {
        expect(extractEmail('')).toBeNull();
      });

      it('should reject only whitespace', () => {
        expect(extractEmail('   ')).toBeNull();
      });

      it('should reject partial email', () => {
        expect(extractEmail('@example.com')).toBeNull();
      });

      it('should reject email without domain', () => {
        expect(extractEmail('user@')).toBeNull();
      });
    });

    describe('suspicious patterns', () => {
      it('should reject email with double dots', () => {
        expect(extractEmail('user..name@example.com')).toBeNull();
      });

      it('should reject email with leading dot', () => {
        expect(extractEmail('.user@example.com')).toBeNull();
      });

      it('should accept email with single dots in valid positions', () => {
        expect(extractEmail('first.last@example.com')).toBe('first.last@example.com');
      });
    });

    describe('natural language input', () => {
      it('should reject long natural language message', () => {
        const message = 'Hi, my email is user@example.com and I would like to sign up for your service';
        expect(extractEmail(message)).toBeNull();
      });

      it('should reject sentence with email mention', () => {
        expect(extractEmail('My email is not working')).toBeNull();
      });

      it('should reject long text over 100 chars', () => {
        const longText = 'a'.repeat(101);
        expect(extractEmail(longText)).toBeNull();
      });

      it('should reject message without @ symbol', () => {
        expect(extractEmail('Please send me information')).toBeNull();
      });

      it('should reject quoted email in long sentence', () => {
        const message = 'You can reach me at "user@example.com" tomorrow';
        expect(extractEmail(message)).toBeNull();
      });
    });

    describe('boundary conditions', () => {
      it('should accept email at exactly 99 characters', () => {
        const localPart = 'a'.repeat(64);
        const domain = 'b'.repeat(30) + '.com';
        const email = `${localPart}@${domain}`;
        if (email.length < 100) {
          const result = extractEmail(email);
          expect(result).not.toBeNull();
        }
      });

      it('should reject text at exactly 100 characters without valid email', () => {
        const text = 'a'.repeat(99) + '@';
        expect(extractEmail(text)).toBeNull();
      });

      it('should handle short text with @ but invalid format', () => {
        expect(extractEmail('user@')).toBeNull();
        expect(extractEmail('@domain')).toBeNull();
        expect(extractEmail('@')).toBeNull();
      });
    });

    describe('mailto and URL edge cases', () => {
      it('should reject mailto URL (too long)', () => {
        expect(extractEmail('mailto:user@example.com')).toBeNull();
      });

      it('should reject URL with email', () => {
        expect(extractEmail('https://example.com/contact?email=user@example.com')).toBeNull();
      });
    });

    describe('natural-language extraction', () => {
      it('extracts email from Portuguese natural-language message with 8 surrounding tokens', () => {
        expect(extractEmail('Mas fechado, vamos criar com o e-mail xilosi1567@bpotogo.com')).toBe('xilosi1567@bpotogo.com');
      });

      it('extracts email from English natural-language message', () => {
        expect(extractEmail("Let's create with test@example.com")).toBe('test@example.com');
      });

      it('extracts email from Spanish natural-language message', () => {
        expect(extractEmail('Vamos con prueba@ejemplo.com')).toBe('prueba@ejemplo.com');
      });

      it('still rejects messages with multiple email candidates', () => {
        expect(extractEmail('Contact a@b.com and cc c@d.com')).toBeNull();
      });

      it('still rejects long messages over 100 characters even with a single email', () => {
        const longMsg = 'Quero criar minha conta com o e-mail test@example.com por favor me ajudem a começar agora';
        expect(extractEmail(longMsg)).toBeNull();
      });
    });
  });

  describe('isValidEmail', () => {
    it('should validate correct email', () => {
      expect(isValidEmail('user@example.com')).toBe(true);
    });

    it('should reject invalid email', () => {
      expect(isValidEmail('not-an-email')).toBe(false);
    });

    it('should reject empty string', () => {
      expect(isValidEmail('')).toBe(false);
    });

    it('should reject email without domain', () => {
      expect(isValidEmail('user@')).toBe(false);
    });

    it('should accept email with subdomain', () => {
      expect(isValidEmail('user@mail.example.com')).toBe(true);
    });
  });

  describe('EmailSchema', () => {
    it('should validate using Zod schema', () => {
      const result = EmailSchema.safeParse('user@example.com');
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toBe('user@example.com');
      }
    });

    it('should reject invalid format', () => {
      const result = EmailSchema.safeParse('invalid');
      expect(result.success).toBe(false);
    });

    it('should provide error on invalid email', () => {
      const result = EmailSchema.safeParse('not-an-email');
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBeDefined();
      }
    });
  });
});
