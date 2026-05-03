/**
 * Zod validation schemas for identity types
 * Enforces format rules for wid, aid, and uid
 */

import { z } from 'zod';

/**
 * WhatsApp ID (wid) schema
 * Format: phone number, typically 10-15 digits
 * Example: "5511991604758"
 */
export const WidSchema = z
  .string()
  .min(10, 'WhatsApp ID must be at least 10 characters')
  .max(15, 'WhatsApp ID must be at most 15 characters')
  .regex(/^\d+$/, 'WhatsApp ID must contain only digits')
  .describe('WhatsApp customer identifier (phone number format)');

/**
 * Account ID (aid) schema
 * Format: alphanumeric string, 8-32 characters
 * Example: "ZCbY4s4BpUcMPj"
 */
export const AidSchema = z
  .string()
  .min(8, 'Account ID must be at least 8 characters')
  .max(32, 'Account ID must be at most 32 characters')
  .regex(/^[a-zA-Z0-9_-]+$/, 'Account ID must be alphanumeric (including _ and -)')
  .describe('Account/Store identifier');

/**
 * User ID (uid) schema
 * Format: alphanumeric string with optional prefix, 5-64 characters
 * Example: "user_abc123" or "staff_xyz789"
 */
export const UidSchema = z
  .string()
  .min(5, 'User ID must be at least 5 characters')
  .max(64, 'User ID must be at most 64 characters')
  .regex(/^[a-zA-Z0-9_-]+$/, 'User ID must be alphanumeric (including _ and -)')
  .describe('Internal user identifier');

/**
 * Identity context schema for validation
 */
export const IdentityContextSchema = z.object({
  wid: WidSchema.optional(),
  aid: AidSchema.optional(),
  uid: UidSchema.optional(),
});

/**
 * Type guard for checking if a value is a valid wid
 */
export function isValidWid(value: unknown): value is string {
  return WidSchema.safeParse(value).success;
}

/**
 * Type guard for checking if a value is a valid aid
 */
export function isValidAid(value: unknown): value is string {
  return AidSchema.safeParse(value).success;
}

/**
 * Type guard for checking if a value is a valid uid
 */
export function isValidUid(value: unknown): value is string {
  return UidSchema.safeParse(value).success;
}
