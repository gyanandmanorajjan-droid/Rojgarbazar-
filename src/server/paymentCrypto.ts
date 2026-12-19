import crypto from 'node:crypto';
import type { GatewayWebhookEventSummary } from '../shared/types';

export function timingSafeHexEquals(expectedHex: string, actualHex: string): boolean {
  if (!expectedHex || !actualHex) return false;
  if (!/^[a-fA-F0-9]+$/.test(expectedHex) || !/^[a-fA-F0-9]+$/.test(actualHex)) {
    return false;
  }
  const a = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  const b = Buffer.from(actualHex.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function timingSafeBase64Equals(expectedB64: string, actualB64: string): boolean {
  if (!expectedB64 || !actualB64) return false;
  const a = Buffer.from(expectedB64.trim(), 'utf8');
  const b = Buffer.from(actualB64.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}



export function computeCashfreeWebhookSignature(
  timestampHeader: string,
  rawBody: Buffer | string,
  webhookSecret: string,
): string {
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const payload = `${timestampHeader}${bodyStr}`;
  return crypto.createHmac('sha256', webhookSecret).update(payload).digest('base64');
}

export function verifyCashfreeWebhookSignature(
  timestampHeader: string | undefined,
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
): boolean {
  if (!timestampHeader || !signatureHeader || !webhookSecret) return false;
  const expected = computeCashfreeWebhookSignature(timestampHeader, rawBody, webhookSecret);
  return timingSafeBase64Equals(expected, signatureHeader);
}



export function signServerAttestation(payload: Record<string, unknown>, signingKey: string): string {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return crypto.createHmac('sha256', signingKey).update(canonical).digest('hex');
}

export class IdempotencyLedger {
  private processedKeys = new Map<string, { processedAt: number; result: unknown }>();

  has(key: string): boolean {
    return this.processedKeys.has(key);
  }

  get<T>(key: string): T | undefined {
    return this.processedKeys.get(key)?.result as T | undefined;
  }

  claim(key: string, result: unknown): boolean {
    if (this.processedKeys.has(key)) {
      return false;
    }
    this.processedKeys.set(key, { processedAt: Date.now(), result });
    return true;
  }
}

export class WebhookAuditRingBuffer {
  private entries: GatewayWebhookEventSummary[] = [];
  private maxEntries: number;

  constructor(maxEntries = 50) {
    this.maxEntries = maxEntries;
  }

  push(entry: GatewayWebhookEventSummary): void {
    this.entries.unshift(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries;
    }
  }

  list(): GatewayWebhookEventSummary[] {
    return [...this.entries];
  }
}
