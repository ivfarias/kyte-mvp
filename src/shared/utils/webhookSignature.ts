import crypto from 'crypto';

/**
 * Verify Meta's X-Hub-Signature-256 HMAC header against the raw request body.
 * Returns true only when the signature is valid and appSecret is configured.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!appSecret || !signatureHeader) return false;

  const expectedPrefix = 'sha256=';
  if (!signatureHeader.startsWith(expectedPrefix)) return false;

  const claimedHex = signatureHeader.slice(expectedPrefix.length);
  if (!claimedHex) return false;

  // SHA-256 always produces 64 hex chars. Reject malformed input early
  // because Buffer.from(hex, 'hex') silently truncates non-hex characters.
  if (!/^[0-9a-f]{64}$/i.test(claimedHex)) return false;

  const expected = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  const expectedBuffer = Buffer.from(expected, 'hex');
  const claimedBuffer = Buffer.from(claimedHex, 'hex');

  return crypto.timingSafeEqual(expectedBuffer, claimedBuffer);
}
