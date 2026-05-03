import type { CacheService } from '../../infrastructure/persistence/services/CacheService.js';

export type ScenarioStep = {
  id: string;
  label: string;
  customer: string;
  goal: string;
  expected: string;
  validations: string[];
};

export type ScenarioDefinition = {
  id: string;
  title: string;
  description: string;
  steps: ScenarioStep[];
};

export type ScenarioSummary = {
  id: string;
  title: string;
  description: string;
  stepCount: number;
};

export type ScenarioRunStepResult = {
  step: ScenarioStep;
  actualResponse: string;
  requestId: string;
  validations: Array<{ rule: string; passed: boolean }>;
};

export type ScenarioRunResult = {
  scenario: ScenarioDefinition;
  steps: ScenarioRunStepResult[];
  passedValidations: number;
  totalValidations: number;
};

const scenarioDefinitions: ScenarioDefinition[] = [
  {
    id: 'scenario-1',
    title: 'Product discovery greeting',
    description:
      'Customer asks about available coffees. Portfolio agent must greet as the store owner and highlight the top drinks from the Kyte catalog.',
    steps: [
      {
        id: 'scenario-1-step-1',
        label: 'Customer browses coffees',
        customer: 'Olá, quais são os cafés disponíveis?',
        goal:
          'List at least Espresso Tradicional, Cappuccino, and Café Filtrado Especial while inviting the shopper to pick one.',
        expected:
          'Portfolio agent greets by store name and lists Espresso Tradicional (R$ 5.50), Cappuccino (R$ 7.90) and Café Filtrado Especial (R$ 8.50).',
        validations: ['bem-vindo', 'espresso', 'cappuccino', 'filtrado'],
      },
    ],
  },
  {
    id: 'scenario-2',
    title: 'Confirm order and handoff',
    description:
      'Customer confirms they want two Cappuccinos. Portfolio agent acknowledges the order and smoothly sends the shopper to the checkout agent.',
    steps: [
      {
        id: 'scenario-2-step-1',
        label: 'Order confirmation + handoff',
        customer: 'Quero 2 cappuccinos',
        goal:
          'Portfolio agent celebrates the choice, summarizes the order, and triggers checkout. Checkout agent confirms the cart in the same turn.',
        expected:
          'Portfolio agent replies with “Ótima escolha” and mentions the handoff. Checkout agent responds with “Adicionei 2 Cappuccinos ao seu carrinho ...”.',
        validations: ['ótima escolha', 'caixa', '2', 'cappuccino', 'carrinho'],
      },
    ],
  },
  {
    id: 'scenario-3',
    title: 'Checkout flow',
    description:
      'Customer decides to finalize the purchase. Checkout agent must review the cart, ask for customer details, and confirm the order with payment info.',
    steps: [
      {
        id: 'scenario-3-step-1',
        label: 'Request customer details',
        customer: 'Vou finalizar',
        goal:
          'Checkout agent summarizes the cart and asks for name, phone, payment method, and delivery vs pickup.',
        expected:
          'Checkout agent lists the cart (2x Cappuccino) and asks for Nome completo, Telefone, Forma de pagamento, and se é entrega ou retirada.',
        validations: ['carrinho', 'nome completo', 'telefone', 'forma de pagamento', 'entrega ou retirada'],
      },
      {
        id: 'scenario-3-step-2',
        label: 'Confirm order',
        customer: 'João Silva, (11) 99999-9999, PIX, retirada',
        goal:
          'Checkout agent calls the checkout tool, confirms payment, and shares the order link while thanking the shopper.',
        expected:
          'Checkout agent replies with “Pedido confirmado, João”, the total (R$ 15.80) and a tracking link.',
        validations: ['pedido confirmado', 'joão', 'total', 'pix', 'https://'],
      },
    ],
  },
  {
    id: 'scenario-4',
    title: 'Returning customer context',
    description:
      'A customer who purchased before returns. Portfolio agent should greet them by name and mention their previous Cappuccino order.',
    steps: [
      {
        id: 'scenario-4-step-1',
        label: 'Recognize returning shopper',
        customer: 'Oi, quero fazer outro pedido',
        goal:
          'Portfolio agent reads stored conversation metadata and greets the customer with a callback to their last order.',
        expected:
          'Portfolio agent says “Bem-vindo de volta, João” and references their previous Cappuccinos before offering new suggestions.',
        validations: ['bem-vindo de volta', 'joão', 'cappuccino'],
      },
    ],
  },
];

export function listScenarios(): ScenarioSummary[] {
  return scenarioDefinitions.map((scenario) => ({
    id: scenario.id,
    title: scenario.title,
    description: scenario.description,
    stepCount: scenario.steps.length,
  }));
}

export function getScenarioById(id: string): ScenarioDefinition | undefined {
  return scenarioDefinitions.find((scenario) => scenario.id === id);
}

export function normalizeScenarioId(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.startsWith('scenario-')) return trimmed;
  if (/^\d+$/.test(trimmed)) return `scenario-${trimmed}`;
  return null;
}

export type RunScenarioWithServiceOptions = {
  service: {
    processMessage(
      message: string,
      userId: string,
      cache?: CacheService,
      requestId?: string
    ): Promise<string>;
  };
  scenarioId: string;
  userId: string;
  cache?: CacheService;
};

export async function runScenarioWithService({
  service,
  scenarioId,
  userId,
  cache,
}: RunScenarioWithServiceOptions): Promise<ScenarioRunResult> {
  const scenario = getScenarioById(scenarioId);
  if (!scenario) {
    throw new Error(`Scenario ${scenarioId} not found`);
  }

  const steps: ScenarioRunStepResult[] = [];
  let passedValidations = 0;
  let totalValidations = 0;

  for (let index = 0; index < scenario.steps.length; index += 1) {
    const step = scenario.steps[index];
    const requestId = `scenario-${scenario.id}-step-${index + 1}-${Date.now()}`;
    const response = await service.processMessage(step.customer, userId, cache, requestId);
    const validationResults = (step.validations ?? []).map((rule) => {
      const passed = response.toLowerCase().includes(rule.toLowerCase());
      if (passed) passedValidations += 1;
      totalValidations += 1;
      return { rule, passed };
    });

    steps.push({
      step,
      actualResponse: response,
      requestId,
      validations: validationResults,
    });
  }

  return {
    scenario,
    steps,
    passedValidations,
    totalValidations,
  };
}

