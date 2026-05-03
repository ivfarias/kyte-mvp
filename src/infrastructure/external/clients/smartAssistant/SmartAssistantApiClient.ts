import { z } from 'zod';

import { HttpClient } from '../http/HttpClient.js';
import { isHttpStatus } from '../http/errorStatus.js';
import { config } from '../../../../shared/config/config.js';

const AskKaiResponseSchema = z
  .object({
    response: z.string(),
    agent: z.string(),
    found: z.boolean(),
  })
  .passthrough();

const ValidatePhoneResponseSchema = z
  .object({
    found: z.boolean(),
    aid: z.string().nullable(),
    uid: z.string().nullable(),
    name: z.string().nullable().optional(),
    email: z.string().nullable(),
    is_owner: z.boolean(),
    plan: z.string().nullable(),
    plan_status: z.string().nullable(),
    saved_to_bank: z.boolean().nullable(),
    message: z.string().nullable(),
  })
  .passthrough();

const RegisterIdentityResponseSchema = z
  .object({
    registered: z.boolean(),
    phone: z.string(),
    aid: z.string(),
    message: z.string().nullable().optional(),
  })
  .passthrough();

export interface SmartAssistantAskKaiInput {
  phone: string;
  question: string;
}

export interface SmartAssistantValidatePhoneInput {
  phone: string;
  save_to_bank?: boolean;
}

export interface SmartAssistantRegisterIdentityInput {
  phone: string;
  aid: string;
}

export type SmartAssistantAskKaiResponse = z.infer<typeof AskKaiResponseSchema>;
export type SmartAssistantValidatePhoneResponse = z.infer<typeof ValidatePhoneResponseSchema>;
export type SmartAssistantRegisterIdentityResponse = z.infer<typeof RegisterIdentityResponseSchema>;

function extractErrorMessage(error: unknown): string {
  const body = (error as { responseBody?: Record<string, unknown> } | null)?.responseBody;
  return typeof body?.message === 'string'
    ? body.message
    : 'No account found for this phone number.';
}

function buildValidatePhoneNotFoundResponse(error: unknown): SmartAssistantValidatePhoneResponse {
  return {
    found: false,
    aid: null,
    uid: null,
    name: null,
    email: null,
    is_owner: false,
    plan: null,
    plan_status: null,
    saved_to_bank: null,
    message: extractErrorMessage(error),
  };
}

const STAGE_SMART_ASSISTANT_BASE_URL = 'https://kyte-api-stage.kyte.site/kyte-ai';
const PROD_SMART_ASSISTANT_BASE_URL = 'https://kyte-api.kyte.site/kyte-ai';

function deriveApiBaseUrl(authApiUrl: string): string | null {
  try {
    const authUrl = new URL(authApiUrl);
    authUrl.pathname = '/kyte-ai';
    authUrl.search = '';
    authUrl.hash = '';
    return authUrl.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function resolveDefaultBaseUrl(): string {
  if (config.smartAssistantApi.baseUrl) {
    return config.smartAssistantApi.baseUrl;
  }

  const derivedBaseUrl = deriveApiBaseUrl(config.kyteAuth?.apiUrl);
  if (derivedBaseUrl) {
    return derivedBaseUrl;
  }

  return config.env === 'production' ? PROD_SMART_ASSISTANT_BASE_URL : STAGE_SMART_ASSISTANT_BASE_URL;
}

export class SmartAssistantApiClient {
  private readonly http: HttpClient;
  private readonly headers: Record<string, string | undefined>;

  constructor(http?: HttpClient) {
    this.http =
      http ??
      new HttpClient(
        resolveDefaultBaseUrl(),
        config.smartAssistantApi.timeoutMs,
        config.smartAssistantApi.retries
      );
    this.headers = {
      ...(config.smartAssistantApi.subscriptionKey && {
        'Ocp-Apim-Subscription-Key': config.smartAssistantApi.subscriptionKey,
      }),
    };
  }

  async askKai(input: SmartAssistantAskKaiInput): Promise<SmartAssistantAskKaiResponse> {
    const response = await this.http.request<unknown>({
      method: 'POST',
      path: '/kai',
      body: input,
      headers: this.headers,
      timeoutMs: config.smartAssistantApi.timeoutMs,
      retries: config.smartAssistantApi.retries,
      noRetryStatuses: [400, 404],
    });

    return AskKaiResponseSchema.parse(response);
  }

  async validatePhone(
    input: SmartAssistantValidatePhoneInput
  ): Promise<SmartAssistantValidatePhoneResponse> {
    let response: unknown;
    try {
      response = await this.http.request<unknown>({
        method: 'POST',
        path: '/kai/validate-phone',
        body: input,
        headers: this.headers,
        timeoutMs: config.smartAssistantApi.timeoutMs,
        retries: config.smartAssistantApi.retries,
        noRetryStatuses: [400, 404],
      });
    } catch (error) {
      if (isHttpStatus(error, 404)) {
        return ValidatePhoneResponseSchema.parse(buildValidatePhoneNotFoundResponse(error));
      }
      throw error;
    }

    return ValidatePhoneResponseSchema.parse(response);
  }

  async registerIdentity(
    input: SmartAssistantRegisterIdentityInput
  ): Promise<SmartAssistantRegisterIdentityResponse> {
    const response = await this.http.request<unknown>({
      method: 'POST',
      path: '/kai/register-identity',
      body: input,
      headers: this.headers,
      timeoutMs: config.smartAssistantApi.timeoutMs,
      retries: config.smartAssistantApi.retries,
      noRetryStatuses: [400, 404],
    });

    return RegisterIdentityResponseSchema.parse(response);
  }
}

export const smartAssistantApiClient = new SmartAssistantApiClient();
