import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { z } from 'zod';
import {
  buildUpiIntentUri,
  calculateOrderCommission,
  computeMembershipWindow,
  DEFAULT_PLATFORM_CONFIG,
  detectUpiProvider,
  evaluateReferralEligibility,
  isValidUpiVpa,
  normalizeUpiVpa,
} from './src/shared/businessRules.ts';
import {
  IdempotencyLedger,
  signServerAttestation,
  verifyCashfreeWebhookSignature,
  WebhookAuditRingBuffer,
} from './src/server/paymentCrypto.ts';
import type {
  AutomatedPaymentGatewayProvider,
  GatewayStatus,
  ProviderGatewayStatus,
  UpiConfigStatus,
  UpiIntentResult,
  UpiValidationResult,
} from './src/shared/types.ts';

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};

// Initialize Firebase Admin ONLY with projectId for ID token verification (requires no IAM).
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const SERVER_ATTESTATION_KEY =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const paymentIdempotency = new IdempotencyLedger();
const webhookIdempotency = new IdempotencyLedger();
const refundIdempotency = new IdempotencyLedger();
const webhookAuditBuffer = new WebhookAuditRingBuffer(50);



function getCashfreeProviderStatus(): ProviderGatewayStatus {
  const appId = process.env.CASHFREE_APP_ID?.trim() || '';
  const secretKey = process.env.CASHFREE_SECRET_KEY?.trim() || '';
  const webhookSecret =
    process.env.CASHFREE_WEBHOOK_SECRET?.trim() || process.env.CASHFREE_SECRET_KEY?.trim() || '';
  const envMode = process.env.CASHFREE_ENV?.trim().toLowerCase() === 'production' ? 'live' : 'sandbox';
  const missing: string[] = [];
  if (!appId) missing.push('CASHFREE_APP_ID');
  if (!secretKey) missing.push('CASHFREE_SECRET_KEY');
  if (!webhookSecret) missing.push('CASHFREE_WEBHOOK_SECRET');

  return {
    provider: 'cashfree',
    configured: Boolean(appId && secretKey && webhookSecret),
    checkoutReady: Boolean(appId && secretKey),
    webhookReady: Boolean(webhookSecret),
    mode: appId && secretKey ? envMode : 'unconfigured',
    missingEnvVars: missing,
    webhookPath: '/api/webhooks/cashfree',
  };
}

function getCashfreeBaseUrl(): string {
  return process.env.CASHFREE_ENV?.trim().toLowerCase() === 'production'
    ? 'https://api.cashfree.com/pg'
    : 'https://sandbox.cashfree.com/pg';
}

function getGatewayStatus(): GatewayStatus {
  const cashfree = getCashfreeProviderStatus();
  const activeProviders: AutomatedPaymentGatewayProvider[] = [];
  if (cashfree.checkoutReady) activeProviders.push('cashfree');

  return {
    configured: cashfree.configured,
    provider: 'cashfree',
    activeProviders,
    keyIdPresent: Boolean(process.env.CASHFREE_APP_ID?.trim()),
    keySecretPresent: Boolean(process.env.CASHFREE_SECRET_KEY?.trim()),
    webhookSecretPresent: Boolean(
      process.env.CASHFREE_WEBHOOK_SECRET?.trim() || process.env.CASHFREE_SECRET_KEY?.trim(),
    ),
    mode: cashfree.mode,
    missingEnvVars: cashfree.missingEnvVars,
    providers: {
      cashfree,
    },
  };
}

interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer authorization token.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty authorization token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Verified email address is required.' });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase ID token.' });
  }
}

function getAllowedAdmins(): string[] {
  const raw = process.env.ADMIN_EMAILS || 'gyanandmanorajjan@gmail.com';
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const email = (req.user?.email || '').toLowerCase();
  if (!email || !getAllowedAdmins().includes(email)) {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  next();
}

const createOrderSchema = z.object({
  gateway: z.enum(['cashfree']).default('cashfree'),
  purpose: z.enum(['order_checkout', 'seller_membership', 'seller_renewal', 'wallet_topup']),
  referenceId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/),
  amountInr: z.number().positive().max(10000000),
  idempotencyKey: z.string().min(8).max(128),
  customerPhone: z.string().min(10).max(20).optional(),
});

const verifyPaymentSchema = z.object({
  gateway: z.enum(['cashfree']).default('cashfree'),
  purpose: z.enum(['order_checkout', 'seller_membership', 'seller_renewal', 'wallet_topup']),
  referenceId: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/),
  gatewayOrderId: z.string().min(4).max(128),
  gatewayPaymentId: z.string().min(2).max(128).optional(),
  expectedAmountInr: z.number().positive().max(10000000),
  idempotencyKey: z.string().min(8).max(128),
  hasAgent: z.boolean().optional(),
});

const refundSchema = z.object({
  gateway: z.enum(['cashfree']),
  gatewayOrderId: z.string().min(3).max(128),
  gatewayPaymentId: z.string().min(3).max(128).optional(),
  amountInr: z.number().positive().max(10000000),
  reason: z.string().min(3).max(200),
  idempotencyKey: z.string().min(8).max(128),
});

const upiValidateSchema = z.object({
  upiId: z.string().min(3).max(120),
});

const upiIntentSchema = z.object({
  amountInr: z.number().min(10).max(100000),
  note: z.string().min(2).max(80).optional(),
  referenceId: z.string().regex(/^[a-zA-Z0-9_-]{3,35}$/).optional(),
});

const commissionPreviewSchema = z.object({
  orderAmountInr: z.number().positive().max(10000000),
  hasAgent: z.boolean(),
  paymentStatus: z.enum(['pending', 'verified', 'failed', 'refunded']),
  orderStatus: z.enum([
    'pending_payment',
    'confirmed',
    'packed',
    'shipped',
    'delivered',
    'cancelled',
    'refunded',
  ]),
  fraudFlagged: z.boolean(),
});

const referralPreviewSchema = z.object({
  verifiedOrderCount: z.number().int().min(0),
  verifiedOrderVolumeInr: z.number().min(0),
  daysSinceFirstVerifiedSale: z.number().min(0),
  fraudFlagged: z.boolean(),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (iframe-compatible: never set X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please retry shortly.' },
  });

  const strictPaymentLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Payment rate limit exceeded. Please wait before retrying.' },
  });

  // Signed Cashfree Webhook (raw JSON body + x-webhook-timestamp + x-webhook-signature)
  app.post(
    '/api/webhooks/cashfree',
    strictPaymentLimiter,
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req, res) => {
      const webhookSecret =
        process.env.CASHFREE_WEBHOOK_SECRET?.trim() ||
        process.env.CASHFREE_SECRET_KEY?.trim() ||
        '';
      if (!webhookSecret) {
        res.status(503).json({
          error: 'GATEWAY_NOT_CONFIGURED',
          message: 'CASHFREE_WEBHOOK_SECRET / CASHFREE_SECRET_KEY is not configured on the server.',
        });
        return;
      }

      const signature = req.header('x-webhook-signature');
      const timestamp = req.header('x-webhook-timestamp');
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      if (!verifyCashfreeWebhookSignature(timestamp, rawBody, signature, webhookSecret)) {
        res.status(401).json({ error: 'Invalid Cashfree webhook signature.' });
        return;
      }

      let event: {
        type?: string;
        data?: {
          order?: { order_id?: string; order_amount?: number };
          payment?: { cf_payment_id?: string | number; payment_amount?: number };
        };
      };
      try {
        event = JSON.parse(rawBody.toString('utf8'));
      } catch {
        res.status(400).json({ error: 'Malformed Cashfree webhook JSON payload.' });
        return;
      }

      const orderId = event.data?.order?.order_id;
      const paymentId = event.data?.payment?.cf_payment_id
        ? String(event.data.payment.cf_payment_id)
        : undefined;
      const eventId = `cf:${event.type || 'unknown'}:${paymentId || orderId || timestamp || 'none'}`;

      if (webhookIdempotency.has(eventId)) {
        res.status(200).json({ received: true, duplicate: true, eventId });
        return;
      }

      const summary = {
        eventId,
        provider: 'cashfree' as const,
        event: event.type || 'unknown',
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId,
        amountInr: event.data?.payment?.payment_amount ?? event.data?.order?.order_amount,
        verifiedAt: new Date().toISOString(),
      };
      webhookIdempotency.claim(eventId, summary);
      webhookAuditBuffer.push(summary);

      res.status(200).json({ received: true, duplicate: false, ...summary });
    },
  );

  app.use('/api', apiLimiter);
  app.use('/api', express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'rojgarbazar-api', timestamp: new Date().toISOString() });
  });

  app.get('/api/payments/gateway-status', (_req, res) => {
    res.json(getGatewayStatus());
  });

  app.get(
    '/api/payments/webhook-events',
    requireFirebaseAuth,
    requireAdmin,
    (_req, res) => {
      res.json({ events: webhookAuditBuffer.list() });
    },
  );

  app.get(
    '/api/system/integrations',
    requireFirebaseAuth,
    requireAdmin,
    (_req, res) => {
      res.json({
        firebaseProjectId: firebaseConfig.projectId,
        firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
        firebaseAuthTokenVerification: 'active',
        paymentGateway: getGatewayStatus(),
        serverSideWebhookFirestoreWriteNote:
          'Unattended webhook persistence to Firestore requires a user-owned Blaze project with IAM role roles/datastore.user granted to the runtime service account.',
      });
    },
  );

  // Create Gateway Order (Cashfree Payments)
  app.post(
    '/api/payments/create-order',
    strictPaymentLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid payment order request.', issues: parsed.error.issues });
        return;
      }

      const { gateway, purpose, referenceId, amountInr, idempotencyKey, customerPhone } =
        parsed.data;
      const authoritativeAmountInr =
        purpose === 'seller_membership' || purpose === 'seller_renewal'
          ? DEFAULT_PLATFORM_CONFIG.sellerMembershipFeeInr
          : amountInr;

      const cacheKey = `create:${gateway}:${idempotencyKey}`;
      const cached = paymentIdempotency.get<Record<string, unknown>>(cacheKey);
      if (cached) {
        res.json({ ...cached, deduplicated: true });
        return;
      }

      // Cashfree PG Order Creation
      const cfStatus = getCashfreeProviderStatus();
      if (!cfStatus.checkoutReady) {
        res.status(503).json({
          error: 'GATEWAY_NOT_CONFIGURED',
          message: 'CASHFREE_APP_ID and CASHFREE_SECRET_KEY are not configured on the server.',
          missingEnvVars: cfStatus.missingEnvVars,
        });
        return;
      }

      const cfOrderId = `cf_${referenceId}_${Date.now()}`.slice(0, 48);
      try {
        const cfResponse = await fetch(`${getCashfreeBaseUrl()}/orders`, {
          method: 'POST',
          headers: {
            'x-client-id': process.env.CASHFREE_APP_ID!.trim(),
            'x-client-secret': process.env.CASHFREE_SECRET_KEY!.trim(),
            'x-api-version': '2023-08-01',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            order_id: cfOrderId,
            order_amount: Number(authoritativeAmountInr.toFixed(2)),
            order_currency: 'INR',
            customer_details: {
              customer_id: req.user!.uid.slice(0, 50),
              customer_email: req.user!.email || 'buyer@rojgarbazar.in',
              customer_phone: (customerPhone || '9999999999').replace(/[^0-9]/g, '').slice(-10),
            },
            order_note: `${purpose}:${referenceId}`,
          }),
        });

        const cfData = (await cfResponse.json()) as {
          order_id?: string;
          payment_session_id?: string;
          message?: string;
        };

        if (!cfResponse.ok || !cfData.order_id || !cfData.payment_session_id) {
          res.status(502).json({
            error: 'GATEWAY_ORDER_FAILED',
            message: cfData.message || 'Failed to create order with Cashfree.',
          });
          return;
        }

        const result = {
          gateway: 'cashfree',
          cashfreeMode: cfStatus.mode === 'live' ? 'production' : 'sandbox',
          gatewayOrderId: cfData.order_id,
          paymentSessionId: cfData.payment_session_id,
          amountInr: authoritativeAmountInr,
          currency: 'INR',
          purpose,
          referenceId,
          idempotencyKey,
        };
        paymentIdempotency.claim(cacheKey, result);
        res.status(201).json(result);
      } catch {
        res.status(502).json({
          error: 'GATEWAY_UNREACHABLE',
          message: 'Unable to reach Cashfree API from the server.',
        });
      }
    },
  );

  // Server-Side Payment Verification (Cashfree Payments)
  app.post(
    '/api/payments/verify',
    strictPaymentLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = verifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid verification payload.', issues: parsed.error.issues });
        return;
      }

      const data = parsed.data;
      const authoritativeAmountInr =
        data.purpose === 'seller_membership' || data.purpose === 'seller_renewal'
          ? DEFAULT_PLATFORM_CONFIG.sellerMembershipFeeInr
          : data.expectedAmountInr;

      const replayKey = `verify:${data.gateway}:${data.gatewayOrderId}:${data.gatewayPaymentId || 'none'}`;
      const existingVerification = paymentIdempotency.get<Record<string, unknown>>(replayKey);
      if (existingVerification) {
        res.status(200).json({ ...existingVerification, duplicatePaymentBlocked: true });
        return;
      }

      // Cashfree server-to-server order payments verification
      const appId = process.env.CASHFREE_APP_ID?.trim() || '';
      const secretKey = process.env.CASHFREE_SECRET_KEY?.trim() || '';
      if (!appId || !secretKey) {
        res.status(503).json({
          error: 'GATEWAY_NOT_CONFIGURED',
          message: 'CASHFREE_APP_ID / CASHFREE_SECRET_KEY not configured on the server.',
        });
        return;
      }

      try {
        const cfRes = await fetch(
          `${getCashfreeBaseUrl()}/orders/${encodeURIComponent(data.gatewayOrderId)}/payments`,
          {
            headers: {
              'x-client-id': appId,
              'x-client-secret': secretKey,
              'x-api-version': '2023-08-01',
            },
            signal: AbortSignal.timeout(15000),
          },
        );
        const paymentsList = (await cfRes.json()) as Array<{
          cf_payment_id?: string | number;
          payment_status?: string;
          payment_amount?: number;
          payment_currency?: string;
        }>;

        const matched = Array.isArray(paymentsList)
          ? paymentsList.find(
              (p) =>
                p.payment_status === 'SUCCESS' &&
                p.payment_currency === 'INR' &&
                Math.abs((p.payment_amount || 0) - authoritativeAmountInr) < 0.01,
            )
          : undefined;

        if (!cfRes.ok || !matched) {
          res.status(400).json({
            verified: false,
            error: 'PAYMENT_VERIFICATION_MISMATCH',
            message: 'No verified successful INR payment found on Cashfree for this order.',
          });
          return;
        }
        data.gatewayPaymentId = String(matched.cf_payment_id);
      } catch {
        res.status(502).json({
          verified: false,
          error: 'GATEWAY_FETCH_FAILED',
          message: 'Failed to confirm payment status with Cashfree API.',
        });
        return;
      }

      const membershipWindow =
        data.purpose === 'seller_membership' || data.purpose === 'seller_renewal'
          ? computeMembershipWindow(null, Date.now(), 12)
          : null;

      const commission =
        data.purpose === 'order_checkout'
          ? calculateOrderCommission({
              orderAmountInr: authoritativeAmountInr,
              hasAgent: Boolean(data.hasAgent),
              paymentStatus: 'verified',
              orderStatus: 'confirmed',
              fraudFlagged: false,
            })
          : null;

      const verifiedAt = new Date().toISOString();
      const attestationPayload = {
        payerUid: req.user!.uid,
        gateway: data.gateway,
        purpose: data.purpose,
        referenceId: data.referenceId,
        gatewayOrderId: data.gatewayOrderId,
        gatewayPaymentId: data.gatewayPaymentId || '',
        amountInr: authoritativeAmountInr,
        verifiedAt,
      };

      const result = {
        verified: true,
        captured: true,
        ...attestationPayload,
        membershipWindow,
        commission,
        serverAttestation: signServerAttestation(attestationPayload, SERVER_ATTESTATION_KEY),
      };
      paymentIdempotency.claim(replayKey, result);
      res.json(result);
    },
  );

  // Admin-only Real Gateway Refund Execution
  app.post(
    '/api/payments/refund',
    strictPaymentLimiter,
    requireFirebaseAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res) => {
      const parsed = refundSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid refund payload.', issues: parsed.error.issues });
        return;
      }

      const { gateway, gatewayOrderId, gatewayPaymentId, amountInr, reason, idempotencyKey } =
        parsed.data;

      const existingRefund = refundIdempotency.get<Record<string, unknown>>(idempotencyKey);
      if (existingRefund) {
        res.json({ ...existingRefund, deduplicated: true });
        return;
      }

      // Cashfree refund
      const appId = process.env.CASHFREE_APP_ID?.trim() || '';
      const secretKey = process.env.CASHFREE_SECRET_KEY?.trim() || '';
      if (!appId || !secretKey) {
        res.status(503).json({
          error: 'GATEWAY_NOT_CONFIGURED',
          message: 'CASHFREE_APP_ID / CASHFREE_SECRET_KEY not configured on the server.',
        });
        return;
      }

      try {
        const cfRefundId = `rf_${gatewayOrderId}_${Date.now()}`.slice(0, 40);
        const cfRes = await fetch(
          `${getCashfreeBaseUrl()}/orders/${encodeURIComponent(gatewayOrderId)}/refunds`,
          {
            method: 'POST',
            headers: {
              'x-client-id': appId,
              'x-client-secret': secretKey,
              'x-api-version': '2023-08-01',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              refund_amount: Number(amountInr.toFixed(2)),
              refund_id: cfRefundId,
              refund_note: reason,
            }),
          },
        );
        const cfData = (await cfRes.json()) as { cf_refund_id?: string; message?: string };
        if (!cfRes.ok || !cfData.cf_refund_id) {
          res.status(502).json({
            error: 'GATEWAY_REFUND_FAILED',
            message: cfData.message || 'Cashfree refund request failed.',
          });
          return;
        }
        const result = {
          refunded: true,
          gateway: 'cashfree',
          gatewayRefundId: cfData.cf_refund_id,
          amountInr,
          processedAt: new Date().toISOString(),
        };
        refundIdempotency.claim(idempotencyKey, result);
        res.json(result);
      } catch {
        res.status(502).json({ error: 'GATEWAY_UNREACHABLE', message: 'Cashfree API failed.' });
      }
    },
  );

  // --- UPI Configuration, Validation & NPCI Intent Generation ---
  const DEFAULT_MERCHANT_UPI_VPA = 'yadavshyamveer2738@ibl';
  const DEFAULT_MERCHANT_UPI_NAME = 'RojgarBazar';
  const DEFAULT_MERCHANT_BANK_LABEL = 'Kotak Mahindra Bank - 8516';
  const DEFAULT_UPI_QR_IMAGE = '/assets/aistudio/Screenshot_20261219_221657_PhonePe_218be0cc.jpg';

  function getUpiConfigStatus(): UpiConfigStatus {
    const envVpa = process.env.MERCHANT_UPI_VPA?.trim() || '';
    const envVpaValid = envVpa ? isValidUpiVpa(envVpa) : false;
    const merchantUpiName = process.env.MERCHANT_UPI_NAME?.trim() || DEFAULT_MERCHANT_UPI_NAME;

    if (envVpaValid) {
      const envBankLabel = process.env.MERCHANT_BANK_LABEL?.trim();
      const envQrPath = process.env.MERCHANT_UPI_QR_IMAGE?.trim();
      return {
        configured: true,
        merchantUpiVpa: normalizeUpiVpa(envVpa),
        merchantUpiName,
        ...(envBankLabel ? { bankLabel: envBankLabel } : {}),
        ...(envQrPath ? { qrImagePath: envQrPath } : {}),
        source: 'env',
        missingEnvVars: [],
        cashfreeUpiReady: getCashfreeProviderStatus().checkoutReady,
      };
    }

    return {
      configured: true,
      merchantUpiVpa: DEFAULT_MERCHANT_UPI_VPA,
      merchantUpiName,
      bankLabel: DEFAULT_MERCHANT_BANK_LABEL,
      qrImagePath: DEFAULT_UPI_QR_IMAGE,
      source: 'owner_default',
      missingEnvVars: [],
      cashfreeUpiReady: getCashfreeProviderStatus().checkoutReady,
    };
  }

  app.get('/api/upi/config', (_req, res) => {
    res.json(getUpiConfigStatus());
  });

  app.post('/api/upi/validate', requireFirebaseAuth, (req, res) => {
    const parsed = upiValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      const result: UpiValidationResult = {
        valid: false,
        normalizedVpa: '',
        providerName: 'Invalid UPI Handle',
        reason: 'Enter a valid UPI ID such as name@okaxis or mobile@ybl.',
      };
      res.status(400).json(result);
      return;
    }

    const normalized = normalizeUpiVpa(parsed.data.upiId);
    const valid = isValidUpiVpa(normalized);
    const result: UpiValidationResult = {
      valid,
      normalizedVpa: normalized,
      providerName: detectUpiProvider(normalized),
      ...(valid
        ? {}
        : { reason: 'UPI ID must match name@bankhandle format with no spaces or double dots.' }),
    };
    res.status(valid ? 200 : 400).json(result);
  });

  app.post('/api/upi/intent', strictPaymentLimiter, requireFirebaseAuth, (req, res) => {
    const status = getUpiConfigStatus();
    if (!status.configured || !status.merchantUpiVpa) {
      res.status(503).json({
        error: 'UPI_NOT_CONFIGURED',
        message:
          'MERCHANT_UPI_VPA is not configured on the server. Add your verified business UPI ID to generate live NPCI QR codes.',
        missingEnvVars: status.missingEnvVars,
      });
      return;
    }

    const parsed = upiIntentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_UPI_INTENT',
        message: 'Amount must be between ₹10 and ₹1,00,000.',
        issues: parsed.error.issues,
      });
      return;
    }

    const transactionRef = (
      parsed.data.referenceId || `RB${Date.now().toString(36).toUpperCase()}`
    ).slice(0, 35);
    const note = parsed.data.note || 'RojgarBazar Wallet Top-Up';
    const uri = buildUpiIntentUri({
      pa: status.merchantUpiVpa,
      pn: status.merchantUpiName,
      am: parsed.data.amountInr,
      tn: note,
      tr: transactionRef,
    });

    const payload: UpiIntentResult = {
      uri,
      merchantUpiVpa: status.merchantUpiVpa,
      merchantUpiName: status.merchantUpiName,
      amountInr: parsed.data.amountInr,
      transactionRef,
      note,
    };
    res.json(payload);
  });

  app.post('/api/business/commission-preview', requireFirebaseAuth, (req, res) => {
    const parsed = commissionPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid commission calculation input.' });
      return;
    }
    res.json(calculateOrderCommission(parsed.data));
  });

  app.post('/api/business/referral-eligibility', requireFirebaseAuth, (req, res) => {
    const parsed = referralPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid referral eligibility input.' });
      return;
    }
    res.json(evaluateReferralEligibility(parsed.data));
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`RojgarBazar server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RojgarBazar server:', err);
  process.exit(1);
});
