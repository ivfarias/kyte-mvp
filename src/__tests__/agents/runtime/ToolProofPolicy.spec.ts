import { describe, expect, it } from 'vitest';

import {
  hasAnyCompletionClaim,
  hasRetrievalCompletionClaim,
  hasSideEffectCompletionClaim,
  isStrictToolProofTurn,
  resolveCompletionClaimType,
} from '../../../agents/runtime/ToolProofPolicy.js';

const WITH_QUERY_KYTE = { exposedToolNames: ['query_kyte_store', 'update_user_profile'] };
const WITHOUT_QUERY_KYTE = { exposedToolNames: ['update_user_profile'] };

describe('hasRetrievalCompletionClaim', () => {
  it('matches PT claim: exact Turn-2 phrase that triggered the bug', () => {
    const text = 'Sim. Eu consultei o Kyte agora e o retorno foi que não houve nenhuma venda registrada hoje até o momento.';
    expect(hasRetrievalCompletionClaim(text, WITH_QUERY_KYTE)).toBe(true);
  });

  it('matches PT variants: verifiquei, conferi', () => {
    expect(hasRetrievalCompletionClaim('verifiquei o kyte e não encontrei vendas', WITH_QUERY_KYTE)).toBe(true);
    expect(hasRetrievalCompletionClaim('conferi os dados do kyte agora', WITH_QUERY_KYTE)).toBe(true);
  });

  it('matches EN claim', () => {
    expect(hasRetrievalCompletionClaim('I checked the Kyte store and found no sales.', WITH_QUERY_KYTE)).toBe(true);
    expect(hasRetrievalCompletionClaim('I consulted Kyte data for today.', WITH_QUERY_KYTE)).toBe(true);
  });

  it('matches ES claim', () => {
    expect(hasRetrievalCompletionClaim('Verifiqué los datos en Kyte y no hay ventas.', WITH_QUERY_KYTE)).toBe(true);
  });

  it('handles accented characters via normalization', () => {
    // "Verifiqué" normalizes to "verifique" — must still match
    expect(hasRetrievalCompletionClaim('Verifiqué en kyte', WITH_QUERY_KYTE)).toBe(true);
  });

  it('does not match a normal response that reports data without claiming tool use', () => {
    expect(hasRetrievalCompletionClaim('Hoje não houve nenhuma venda registrada.', WITH_QUERY_KYTE)).toBe(false);
    expect(hasRetrievalCompletionClaim('Aqui estão os resultados da sua loja.', WITH_QUERY_KYTE)).toBe(false);
  });

  it('does not match when query_kyte_store is not in exposed tools', () => {
    const text = 'Sim. Eu consultei o Kyte agora.';
    expect(hasRetrievalCompletionClaim(text, WITHOUT_QUERY_KYTE)).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(hasRetrievalCompletionClaim('', WITH_QUERY_KYTE)).toBe(false);
  });
});

describe('hasAnyCompletionClaim', () => {
  it('fires on retrieval claims', () => {
    expect(hasAnyCompletionClaim('Eu consultei o Kyte agora.', WITH_QUERY_KYTE)).toBe(true);
  });

  it('fires on side-effect claims (update_user_profile)', () => {
    expect(hasAnyCompletionClaim('Atualizei o seu perfil com essas informações.', WITH_QUERY_KYTE)).toBe(true);
  });

  it('returns false when no claim matches', () => {
    expect(hasAnyCompletionClaim('Posso te ajudar com mais alguma coisa?', WITH_QUERY_KYTE)).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(hasAnyCompletionClaim('', WITH_QUERY_KYTE)).toBe(false);
  });
});

describe('hasSideEffectCompletionClaim', () => {
  it('matches PT profile update claim', () => {
    expect(hasSideEffectCompletionClaim('Atualizei o seu perfil com essas informações.', WITH_QUERY_KYTE)).toBe(true);
  });

  it('does not match a retrieval claim', () => {
    expect(hasSideEffectCompletionClaim('Eu consultei o Kyte agora.', WITH_QUERY_KYTE)).toBe(false);
  });
});

describe('resolveCompletionClaimType', () => {
  it('returns "side_effect" for a side-effect claim', () => {
    expect(resolveCompletionClaimType('Atualizei o seu perfil com essas informações.', WITH_QUERY_KYTE)).toBe('side_effect');
  });

  it('returns "retrieval" for a retrieval claim', () => {
    expect(resolveCompletionClaimType('Eu consultei o Kyte agora e o retorno foi que não houve vendas.', WITH_QUERY_KYTE)).toBe('retrieval');
  });

  it('returns null when no claim matches', () => {
    expect(resolveCompletionClaimType('Posso te ajudar com mais alguma coisa?', WITH_QUERY_KYTE)).toBeNull();
  });

  it('returns null when query_kyte_store is not in exposedToolNames', () => {
    expect(resolveCompletionClaimType('Eu consultei o Kyte agora.', WITHOUT_QUERY_KYTE)).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(resolveCompletionClaimType('', WITH_QUERY_KYTE)).toBeNull();
  });
});

describe('isStrictToolProofTurn', () => {
  it('does not force strict proof for operator-intent turns when the authoring skill is not resolved', () => {
    expect(isStrictToolProofTurn({
      analysis: {
        primaryIntent: 'operator_skill_management',
      },
      resolvedSkills: [],
    } as never)).toBe(false);
  });

  it('keeps strict proof for operator-intent turns once the authoring skill is resolved', () => {
    expect(isStrictToolProofTurn({
      analysis: {
        primaryIntent: 'operator_skill_management',
      },
      resolvedSkills: [
        {
          id: 'operator_skill_authoring',
          requiresToolProof: true,
        },
      ],
    } as never)).toBe(true);
  });
});
