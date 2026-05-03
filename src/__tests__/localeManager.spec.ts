import { describe, it, expect } from 'vitest';
import {
  deriveCanonicalLanguageWithProfileFallback,
  getLanguageInstructionForRunContext,
  getLanguageInstructionForUserId,
  resolveUserIdFromRunContext,
} from '../infrastructure/persistence/services/LocaleManager.js';

describe('LocaleManager Logic', () => {

  describe('getLanguageInstructionForUserId', () => {
    it('should return the Portuguese instruction for a Brazilian number', () => {
      const userId = '5511999999999'; // Brazil
      const instruction = getLanguageInstructionForUserId(userId);
      expect(instruction).toContain('Brazilian Portuguese (pt-BR)');
      expect(instruction).toContain('You MUST strictly adhere');
    });

    it('should return the Spanish instruction for a Mexican number', () => {
      const userId = '5215599999999'; // Mexico
      const instruction = getLanguageInstructionForUserId(userId);
      expect(instruction).toContain('Latin American Spanish');
      expect(instruction).toContain('You MUST strictly adhere');
    });

    it('should return the Spanish instruction for an Argentinian number', () => {
      const userId = '5411999999999'; // Argentina
      const instruction = getLanguageInstructionForUserId(userId);
      expect(instruction).toContain('Latin American Spanish');
    });

    it('should default to the English instruction for a number with an unmapped country code', () => {
      const userId = '9999999999'; // Unmapped
      const instruction = getLanguageInstructionForUserId(userId);
      expect(instruction).toBe('You MUST respond in English.');
    });

    it('should default to English for a number from an unsupported language region (e.g., USA)', () => {
      const userId = '14155552671'; // USA number, not in LocaleInfo
      const instruction = getLanguageInstructionForUserId(userId);
      expect(instruction).toBe('You MUST respond in English.');
    });

    it('should default to English for an empty user ID', () => {
      const userId = '';
      const instruction = getLanguageInstructionForUserId(userId);
      expect(instruction).toBe('You MUST respond in English.');
    });
  });

  describe('deriveCanonicalLanguageWithProfileFallback', () => {
    it('uses profile language when userId locale cannot be resolved', () => {
      const canonical = deriveCanonicalLanguageWithProfileFallback('9999999999', 'pt-BR');
      expect(canonical.code).toBe('pt');
      expect(canonical.preference).toBe('pt-BR');
    });

    it('keeps userId-derived locale when userId is resolvable', () => {
      const canonical = deriveCanonicalLanguageWithProfileFallback('5511999999999', 'es-MX');
      expect(canonical.code).toBe('pt');
      expect(canonical.preference).toBe('pt-BR');
    });
  });

  describe('resolveUserIdFromRunContext', () => {
    it('should resolve userId from the root of the context', () => {
      const context = { userId: '12345' };
      expect(resolveUserIdFromRunContext(context)).toBe('12345');
    });

    it('should resolve user_id (snake_case) from the root', () => {
      const context = { user_id: ' 12345 ' }; // With whitespace
      expect(resolveUserIdFromRunContext(context)).toBe('12345');
    });

    it('should resolve userId from the nested context.session object', () => {
      const context = { context: { session: { userId: '54321' } } };
      expect(resolveUserIdFromRunContext(context)).toBe('54321');
    });

    it('should resolve userId from the user.id property', () => {
      const context = { user: { id: 98765 } }; // As a number
      expect(resolveUserIdFromRunContext(context)).toBe('98765');
    });

    it('should return the first valid userId found', () => {
      const context = { userId: 'first', user: { id: 'second' } };
      expect(resolveUserIdFromRunContext(context)).toBe('first');
    });

    it('should throw a TypeError if context is null or undefined', () => {
      expect(() => resolveUserIdFromRunContext(null)).toThrow(
        'Cannot resolve userId: runContext is null or undefined'
      );
      expect(() => resolveUserIdFromRunContext(undefined)).toThrow(
        'Cannot resolve userId: runContext is null or undefined'
      );
    });

    it('should throw a TypeError if no valid userId can be found', () => {
      const context = {}; // Valid empty context
      expect(() => resolveUserIdFromRunContext(context)).toThrow(
        'Could not resolve userId from the provided runContext'
      );
    });

    it('should throw a TypeError for a context with only empty or null userIds', () => {
      const context = { userId: ' ', user_id: null };
      expect(() => resolveUserIdFromRunContext(context)).toThrow(
        'Could not resolve userId from the provided runContext'
      );
    });
  });

  describe('getLanguageInstructionForRunContext', () => {
    it('should return the correct instruction by resolving userId from context', () => {
      const context = { user: { id: '5511987654321' } }; // Brazil
      const instruction = getLanguageInstructionForRunContext(context);
      expect(instruction).toContain('Brazilian Portuguese (pt-BR)');
    });

    it('should throw a TypeError if the userId cannot be resolved', () => {
      const context = {}; // Valid empty context
      expect(() => getLanguageInstructionForRunContext(context)).toThrow(
        'Could not resolve userId from the provided runContext'
      );
    });

    it('should default to English if the resolved userId has no matching locale', () => {
      const context = { userId: '99999' };
      const instruction = getLanguageInstructionForRunContext(context);
      expect(instruction).toBe('You MUST respond in English.');
    });
  });
});
