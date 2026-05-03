import { isValidEmail } from '../../shared/utils/email.js';
import type { UserProfile } from '../../shared/types/UserProfile.js';

export interface UserFactsContractInput {
  profile: UserProfile | null;
}

/**
 * Builds the USER section in Mandate-style identity format.
 * Carries structured merchant context facts for the current turn.
 */
export function buildUserFactsContract(input: UserFactsContractInput): string {
  if (!input.profile) return '';

  const p = input.profile;
  const lines: string[] = [];

  if (p.business?.business_name) {
    lines.push(`business_name=${p.business.business_name}`);
  }
  if (p.business?.category) {
    // Serialized as 'business_type' for consistency with the USER section contract language
    lines.push(`business_type=${p.business.category}`);
  }
  if (p.business?.service_channels?.length) {
    lines.push(`service_channels=${p.business.service_channels.join(',')}`);
  }
  if (p.business?.revenue_tier) {
    lines.push(`revenue_tier=${p.business.revenue_tier}`);
  }
  if (p.business?.registration_status) {
    lines.push(`registration_status=${p.business.registration_status}`);
  }

  if (p.kyte_user) {
    lines.push('kyte_connected=true');
    const connectedEmail = p.identities?.find((id) => isValidEmail(id));
    if (connectedEmail) {
      lines.push(`connected_email=${connectedEmail}`);
    }
  }

  return lines.join('\n');
}
