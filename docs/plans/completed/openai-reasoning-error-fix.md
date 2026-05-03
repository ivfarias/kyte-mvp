### Root Cause

  The OpenAI Responses API with gpt-5-mini (a reasoning model) produces reasoning items in every response. Two competing bugs:

1. **Strip reasoning → 400 error**: Messages reference reasoning items; removing reasoning breaks the API dependency chain
2. **Keep all reasoning → 500 error**: Reasoning items are token-heavy; accumulating them across turns causes request bloat

### ERROR Message

2026-03-27T16:45:07.257Z] ❌ [ERROR] [PortfolioAgent] Error processing message
  └─ userId: *********4758 {
  name: 'Error',
  message: '500 An error occurred while processing your request. You can retry your request, or contact us through our help center at help.openai.com if the error persists. Please include the request ID req_f389e6bbdcd04b1a822095169269348e in your message.',
  stack: 'Error: 500 An error occurred while processing your request. You can retry your request, or contact us through our help center at help.openai.com if the error persists. Please include the request ID req_f389e6bbdcd04b1a822095169269348e in your message.\n' +
    '    at Function.generate (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/openai@6.32.0_ws@8.19.0_zod@4.1.12/node_modules/openai/src/core/error.ts💯14)\n' +
    '    at OpenAI.makeStatusError (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/openai@6.32.0_ws@8.19.0_zod@4.1.12/node_modules/openai/src/client.ts:494:28)\n' +
    '    at OpenAI.makeRequest (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/openai@6.32.0_ws@8.19.0_zod@4.1.12/node_modules/openai/src/client.ts:745:24)\n' +
    '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)\n' +
    '    at async OpenAIResponsesModel._fetchResponse (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-openai@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-openai/src/openaiResponsesModel.ts:2906:19)\n' +
    '    at async `<anonymous>` (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-openai@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-openai/src/openaiResponsesModel.ts:3067:24)\n' +
    '    at async `<anonymous>` (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-core@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-core/src/tracing/createSpans.ts:41:16)\n' +
    '    at async OpenAIResponsesModel.getResponse (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-openai@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-openai/src/openaiResponsesModel.ts:3066:22)\n' +
    '    at async getResponseWithRetry (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-core@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-core/src/runner/modelRetry.ts:675:24)\n' +
    '    at async `<anonymous>` (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-core@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-core/src/run.ts:787:39)'
}
[2026-03-27T16:45:07.296Z] ❌ [ERROR] [WhatsAppRouter] Error processing message
  └─ requestId: dev-1774629892168
  └─ userId: *********4758 {
  name: 'Error',
  message: '500 An error occurred while processing your request. You can retry your request, or contact us through our help center at help.openai.com if the error persists. Please include the request ID req_f389e6bbdcd04b1a822095169269348e in your message.',
  stack: 'Error: 500 An error occurred while processing your request. You can retry your request, or contact us through our help center at help.openai.com if the error persists. Please include the request ID req_f389e6bbdcd04b1a822095169269348e in your message.\n' +
    '    at Function.generate (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/openai@6.32.0_ws@8.19.0_zod@4.1.12/node_modules/openai/src/core/error.ts💯14)\n' +
    '    at OpenAI.makeStatusError (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/openai@6.32.0_ws@8.19.0_zod@4.1.12/node_modules/openai/src/client.ts:494:28)\n' +
    '    at OpenAI.makeRequest (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/openai@6.32.0_ws@8.19.0_zod@4.1.12/node_modules/openai/src/client.ts:745:24)\n' +
    '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)\n' +
    '    at async OpenAIResponsesModel._fetchResponse (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-openai@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-openai/src/openaiResponsesModel.ts:2906:19)\n' +
    '    at async `<anonymous>` (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-openai@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-openai/src/openaiResponsesModel.ts:3067:24)\n' +
    '    at async `<anonymous>` (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-core@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-core/src/tracing/createSpans.ts:41:16)\n' +
    '    at async OpenAIResponsesModel.getResponse (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-openai@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-openai/src/openaiResponsesModel.ts:3066:22)\n' +
    '    at async getResponseWithRetry (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-core@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-core/src/runner/modelRetry.ts:675:24)\n' +
    '    at async `<anonymous>` (/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/node_modules/.pnpm/@openai+agents-core@0.7.2_ws@8.19.0_zod@4.1.12/node_modules/@openai/agents-core/src/run.ts:787:39)'

### Fix Applied (`src/shared/utils/history.ts`)

  **`filterHistoryForModel`** (used for direct API input):

- Keeps reasoning items for API compatibility
- **Caps at 2 reasoning items** (oldest dropped first) to prevent token bloat
- Strips all tool items (function_call, function_call_result, etc.)

  **`windowReplayableMessageHistoryByCount`** (used for transcript building):
- Uses a separate `messagesOnlyFilter` — strips reasoning and tool items
- Only counts user/assistant messages toward the window limit
- This ensures transcripts are clean and windowing isn't distorted by reasoning items

### Key Design Decision

  The two code paths now have intentionally different filtering:

- **API input path**: messages + capped reasoning (for API compatibility)
- **Transcript path**: messages only (for clean context, matching the plan's intent)

### Files Changed

- `src/shared/utils/history.ts` — `capReasoningItems()`, `messagesOnlyFilter()`, refactored `filterHistoryForModel` and `windowReplayableMessageHistoryByCount`
- `src/__tests__/shared/utils/history.spec.ts` — updated tests for new behavior
- `src/__tests__/PortfolioAgent.spec.ts` — updated test to verify reasoning items are retained (not stripped)
