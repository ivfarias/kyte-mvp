/**
 * Identity type definitions for Kira multi-tenant system
 * 
 * Three distinct identifier types:
 * - wid: WhatsApp customer identifier (phone number format)
 * - aid: Account ID for store/tenant (alphanumeric)
 * - uid: User ID for internal staff (alphanumeric)
 */

export type WhatsAppId = string;
export type AccountId = string;
export type UserId = string;

/**
 * Identity context for multi-tenant operations
 */
export interface IdentityContext {
  /** WhatsApp customer identifier (required for conversation operations) */
  wid?: WhatsAppId;
  
  /** Account/Store identifier (required for catalog/cart operations) */
  aid?: AccountId;
  
  /** Internal user identifier (used in nested contexts like store metadata) */
  uid?: UserId;
}

/**
 * Validation result for identity operations
 */
export interface IdentityValidationResult {
  valid: boolean;
  errors?: string[];
  identities?: IdentityContext;
}

/**
 * Identity error metadata for structured error reporting
 */
export interface IdentityErrorMeta {
  identifierType: 'wid' | 'aid' | 'uid';
  identifierValue?: string;
  context?: string;
  validationRule?: string;
}
