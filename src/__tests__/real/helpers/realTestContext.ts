/**
 * Shared test context for real-API integration tests.
 * Provides ephemeral phone numbers and account lifecycle helpers for staging.
 *
 * Phone pattern: 55{XX}991604758 where {XX} is random per test file run.
 * No two runs collide; no cleanup required — staging data is test data.
 */

import { config } from '../../../../shared/config/config.js';
import { SmartAssistantApiClient } from '../../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';
import { KyteAuthClient } from '../../../../infrastructure/external/clients/auth/KyteAuthClient.js';

const smartAssistant = new SmartAssistantApiClient();
const authClient = new KyteAuthClient();

function randomDigits(n: number): string {
  return Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
}

/** Generates a unique test phone number: 55{XX}991604758 */
export function generateTestPhone(): string {
  return `55${randomDigits(2)}991604758`;
}

/** Returns the test email prefix derived from the staging ADMIN_EMAIL */
export function generateTestEmail(phone: string): string {
  const adminEmail = config.kyteAuth.adminEmail; // e.g. kai@kyte.com
  const localPart = adminEmail.split('@')[0];    // e.g. kai
  const suffix = phone.slice(-4);               // e.g. 4758
  return `${localPart}+${suffix}@kyte.com`;
}

export interface CreatedAccount {
  phone: string;
  aid: string;
  uid: string;
  plan: string;
  plan_status: string;
  is_owner: boolean;
}

/**
 * Creates a real Kyte account via the staging API for the given phone.
 * Returns the created account details.
 *
 * Flow: validate-phone (confirms no existing account) → create via auth API
 */
export async function createRealAccount(phone: string): Promise<CreatedAccount> {
  // 1. Confirm phone is unknown (new number)
  const validateResult = await smartAssistant.validatePhone({ phone, save_to_bank: false });
  if (validateResult.found) {
    // Phone already exists — return existing account data
    return {
      phone,
      aid: validateResult.aid!,
      uid: validateResult.uid!,
      plan: validateResult.plan ?? 'free',
      plan_status: validateResult.plan_status ?? 'trial',
      is_owner: validateResult.is_owner,
    };
  }

  // 2. Create account via KyteAuth
  const email = generateTestEmail(phone);
  const createResult = await authClient.createUserByEmail(email, phone, 'pt');

  // 3. Register identity with SmartAssistant
  await smartAssistant.registerIdentity({ phone, aid: createResult.account.aid });

  // 4. Validate to get the full profile
  const revalidate = await smartAssistant.validatePhone({ phone, save_to_bank: false });

  return {
    phone,
    aid: createResult.account.aid,
    uid: createResult.uid,
    plan: revalidate.plan ?? 'free',
    plan_status: revalidate.plan_status ?? 'trial',
    is_owner: revalidate.is_owner,
  };
}

/**
 * Validates that a phone number is registered in the staging SmartAssistant.
 * Returns the account profile or null if not found.
 */
export async function validatePhoneReal(phone: string) {
  return smartAssistant.validatePhone({ phone, save_to_bank: false });
}
