import { describe, expect, it } from 'vitest';
import {
  computeCashfreeWebhookSignature,
  IdempotencyLedger,
  verifyCashfreeWebhookSignature,
  WebhookAuditRingBuffer,
} from '../src/server/paymentCrypto';

describe('Indian Payment Gateways Server-Side Crypto & Idempotency', () => {
  it('verifies valid Cashfree timestamped base64 HMAC-SHA256 webhook signature', () => {
    const secret = 'cf_whsec_test_456';
    const timestamp = '1766000000';
    const rawBody = Buffer.from(
      JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_amount: 500 } } }),
    );
    const validSig = computeCashfreeWebhookSignature(timestamp, rawBody, secret);

    expect(verifyCashfreeWebhookSignature(timestamp, rawBody, validSig, secret)).toBe(true);
    expect(verifyCashfreeWebhookSignature('1766000001', rawBody, validSig, secret)).toBe(false);
    expect(verifyCashfreeWebhookSignature(timestamp, rawBody, 'invalid_b64==', secret)).toBe(false);
  });

  it('blocks duplicate payment or webhook replay via IdempotencyLedger', () => {
    const ledger = new IdempotencyLedger();
    expect(ledger.claim('verify:cf_123', { verified: true })).toBe(true);
    expect(ledger.has('verify:cf_123')).toBe(true);
    expect(ledger.claim('verify:cf_123', { verified: true })).toBe(false);
  });

  it('bounds recent verified webhook event summaries in WebhookAuditRingBuffer', () => {
    const buf = new WebhookAuditRingBuffer(2);
    buf.push({
      eventId: 'ev1',
      provider: 'cashfree',
      event: 'PAYMENT_SUCCESS_WEBHOOK',
      verifiedAt: '2026-12-17T00:00:00Z',
    });
    buf.push({
      eventId: 'ev2',
      provider: 'cashfree',
      event: 'REFUND_STATUS_WEBHOOK',
      verifiedAt: '2026-12-17T00:01:00Z',
    });
    buf.push({
      eventId: 'ev3',
      provider: 'cashfree',
      event: 'PAYMENT_FAILED_WEBHOOK',
      verifiedAt: '2026-12-17T00:02:00Z',
    });
    expect(buf.list().map((e) => e.eventId)).toEqual(['ev3', 'ev2']);
  });
});
