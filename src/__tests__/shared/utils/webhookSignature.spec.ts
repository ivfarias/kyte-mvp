import { describe, it, expect } from 'vitest';
import crypto from 'crypto';

const TEST_SECRET = 'test-app-secret-1234567890';

function computeValidSignature(payload: string, secret: string): string {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

import { verifyWebhookSignature } from '../../../shared/utils/webhookSignature.js';

describe('verifyWebhookSignature', () => {
  const payload = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: '123', changes: [{ value: { messages: [{ id: 'wamid.test', from: '5511999999999', type: 'text', text: { body: 'hello' } }] } }] }],
  });

  it('returns true for a valid X-Hub-Signature-256 header', () => {
    const signature = computeValidSignature(payload, TEST_SECRET);
    expect(verifyWebhookSignature(payload, signature, TEST_SECRET)).toBe(true);
  });

  it('returns false for an invalid signature', () => {
    expect(verifyWebhookSignature(payload, 'sha256=deadbeef', TEST_SECRET)).toBe(false);
  });

  it('returns false when signature header is missing', () => {
    expect(verifyWebhookSignature(payload, undefined, TEST_SECRET)).toBe(false);
  });

  it('returns false when signature header is empty string', () => {
    expect(verifyWebhookSignature(payload, '', TEST_SECRET)).toBe(false);
  });

  it('returns false for signature with wrong prefix (not sha256=)', () => {
    const hex = crypto.createHmac('sha256', TEST_SECRET).update(payload).digest('hex');
    expect(verifyWebhookSignature(payload, `sha1=${hex}`, TEST_SECRET)).toBe(false);
  });

  it('returns false when appSecret is empty (not configured)', () => {
    const signature = computeValidSignature(payload, TEST_SECRET);
    expect(verifyWebhookSignature(payload, signature, '')).toBe(false);
  });

  it('rejects a signature computed with a different secret', () => {
    const wrongSignature = computeValidSignature(payload, 'wrong-secret');
    expect(verifyWebhookSignature(payload, wrongSignature, TEST_SECRET)).toBe(false);
  });

  it('handles unicode payload correctly', () => {
    const unicodePayload = JSON.stringify({ text: 'Olá, tudo bem? 🎉' });
    const signature = computeValidSignature(unicodePayload, TEST_SECRET);
    expect(verifyWebhookSignature(unicodePayload, signature, TEST_SECRET)).toBe(true);
  });
});
