import { describe, expect, it } from 'vitest';
import { matchTriggers, normalizeMatchingText, toPlainTextFromMarkdown } from '../../../shared/utils/text.js';

describe('toPlainTextFromMarkdown', () => {
  it('preserves underscores inside raw URLs', () => {
    const input =
      'Abra este link para finalizar a conexão: ' +
      'https://pos.auth.kyteapp.com?wid=5511991604758&_r=https%3A%2F%2Fwa.me%2F19894445983%3Ftext%3Dkyte_connected';

    expect(toPlainTextFromMarkdown(input)).toBe(input);
  });
});

describe('normalizeMatchingText', () => {
  it('lowercases and removes accents for heuristic matching', () => {
    expect(normalizeMatchingText('Catálogo e Crédito')).toBe('catalogo e credito');
  });
});

describe('matchTriggers', () => {
  it('returns count 0 when no triggers match', () => {
    const result = matchTriggers(['vendas', 'estoque'], 'o cliente não tem produtos');
    expect(result.count).toBe(0);
    expect(result.matchedTriggers).toHaveLength(0);
  });

  it('returns count 1 when one trigger matches', () => {
    const result = matchTriggers(['vendas', 'estoque'], 'quantas vendas teve hoje');
    expect(result.count).toBe(1);
    expect(result.matchedTriggers).toEqual(['vendas']);
  });

  it('handles accents in triggers via normalization', () => {
    const result = matchTriggers(['Catálogo', 'crédito'], 'qual o catalogo de credito');
    expect(result.count).toBe(2);
    expect(result.matchedTriggers).toEqual(['Catálogo', 'crédito']);
  });

  it('deduplicates triggers before matching', () => {
    // Duplicate normalized triggers should only count once
    const result = matchTriggers(['vendas', 'vendas', 'vendas'], 'vendas do dia');
    expect(result.count).toBe(1);
    expect(result.matchedTriggers).toEqual(['vendas']);
  });

  it('deduplicates triggers that normalize to the same string', () => {
    // 'Vendas', 'vendas', 'VENDAS' all normalize to 'vendas'
    const result = matchTriggers(['Vendas', 'vendas', 'VENDAS'], 'quantas vendas teve');
    expect(result.count).toBe(1);
    expect(result.matchedTriggers).toEqual(['Vendas']);
  });

  it('handles undefined triggers', () => {
    const result = matchTriggers(undefined, 'alguma mensagem');
    expect(result.count).toBe(0);
    expect(result.matchedTriggers).toHaveLength(0);
  });

  it('handles empty trigger array', () => {
    const result = matchTriggers([], 'qualquer mensagem');
    expect(result.count).toBe(0);
    expect(result.matchedTriggers).toHaveLength(0);
  });

  it('returns count 2 when two different triggers match', () => {
    const result = matchTriggers(['vendas', 'estoque'], 'vendas e estoque estão bem');
    expect(result.count).toBe(2);
    expect(result.matchedTriggers).toEqual(['vendas', 'estoque']);
  });
});
