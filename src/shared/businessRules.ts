import type {
  CommissionStatus,
  OrderPaymentStatus,
  OrderStatus,
  PlatformConfig,
  SellerProfile,
} from './types';

export const DEFAULT_PLATFORM_CONFIG: Omit<PlatformConfig, 'updatedBy' | 'updatedAt'> = {
  totalCommissionPct: 5,
  agentCommissionPct: 2,
  platformCommissionPct: 3,
  sellerMembershipFeeInr: 500,
  sellerMembershipMonths: 12,
  referralBonusTotalInr: 500,
  referrerShareInr: 250,
  newAgentShareInr: 250,
  referralMinOrderInr: 500,
  referralPayoutDelayDays: 14,
};

export function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatInr(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

export function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object' && ts !== null) {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function isSellerMembershipActive(
  seller: Pick<SellerProfile, 'membershipStatus' | 'membershipExpiresAt'> | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!seller) return false;
  if (seller.membershipStatus !== 'active') return false;
  const expiresMs = toMillis(seller.membershipExpiresAt);
  if (expiresMs === null) return false;
  return expiresMs > nowMs;
}

export function computeMembershipWindow(
  currentExpiresAt: unknown,
  nowMs: number = Date.now(),
  months: number = 12,
): { startsAt: Date; endsAt: Date } {
  const existingMs = toMillis(currentExpiresAt);
  const baseMs = existingMs !== null && existingMs > nowMs ? existingMs : nowMs;
  const startsAt = new Date(baseMs);
  const endsAt = new Date(baseMs);
  endsAt.setMonth(endsAt.getMonth() + months);
  return { startsAt, endsAt };
}

export interface CommissionCalculationInput {
  orderAmountInr: number;
  hasAgent: boolean;
  paymentStatus: OrderPaymentStatus;
  orderStatus: OrderStatus;
  fraudFlagged: boolean;
  config?: Pick<PlatformConfig, 'totalCommissionPct' | 'agentCommissionPct' | 'platformCommissionPct'>;
}

export interface CommissionCalculationResult {
  eligible: boolean;
  reason?: string;
  totalRatePct: number;
  agentRatePct: number;
  platformRatePct: number;
  totalCommissionInr: number;
  agentCommissionInr: number;
  platformCommissionInr: number;
  status: CommissionStatus;
}

export function calculateOrderCommission(
  input: CommissionCalculationInput,
): CommissionCalculationResult {
  const cfg = input.config ?? DEFAULT_PLATFORM_CONFIG;

  if (input.orderAmountInr <= 0) {
    return {
      eligible: false,
      reason: 'Order amount must be positive.',
      totalRatePct: cfg.totalCommissionPct,
      agentRatePct: input.hasAgent ? cfg.agentCommissionPct : 0,
      platformRatePct: cfg.platformCommissionPct,
      totalCommissionInr: 0,
      agentCommissionInr: 0,
      platformCommissionInr: 0,
      status: 'reversed',
    };
  }

  if (input.fraudFlagged) {
    return {
      eligible: false,
      reason: 'Order flagged for fraud; commissions are blocked.',
      totalRatePct: cfg.totalCommissionPct,
      agentRatePct: input.hasAgent ? cfg.agentCommissionPct : 0,
      platformRatePct: cfg.platformCommissionPct,
      totalCommissionInr: 0,
      agentCommissionInr: 0,
      platformCommissionInr: 0,
      status: 'reversed',
    };
  }

  if (input.orderStatus === 'cancelled' || input.orderStatus === 'refunded') {
    return {
      eligible: false,
      reason: `Order is ${input.orderStatus}; commission reversed.`,
      totalRatePct: cfg.totalCommissionPct,
      agentRatePct: input.hasAgent ? cfg.agentCommissionPct : 0,
      platformRatePct: cfg.platformCommissionPct,
      totalCommissionInr: 0,
      agentCommissionInr: 0,
      platformCommissionInr: 0,
      status: 'reversed',
    };
  }

  if (input.paymentStatus !== 'verified') {
    return {
      eligible: false,
      reason: 'Payment not verified by server/webhook yet.',
      totalRatePct: cfg.totalCommissionPct,
      agentRatePct: input.hasAgent ? cfg.agentCommissionPct : 0,
      platformRatePct: cfg.platformCommissionPct,
      totalCommissionInr: 0,
      agentCommissionInr: 0,
      platformCommissionInr: 0,
      status: 'pending_verification',
    };
  }

  const agentRatePct = input.hasAgent ? cfg.agentCommissionPct : 0;
  const platformRatePct = cfg.platformCommissionPct;
  const agentCommissionInr = roundInr((input.orderAmountInr * agentRatePct) / 100);
  const platformCommissionInr = roundInr((input.orderAmountInr * platformRatePct) / 100);
  const totalCommissionInr = roundInr(agentCommissionInr + platformCommissionInr);

  return {
    eligible: true,
    totalRatePct: roundInr(agentRatePct + platformRatePct),
    agentRatePct,
    platformRatePct,
    totalCommissionInr,
    agentCommissionInr,
    platformCommissionInr,
    status: 'eligible',
  };
}

export interface ReferralEligibilityInput {
  verifiedOrderCount: number;
  verifiedOrderVolumeInr: number;
  daysSinceFirstVerifiedSale: number;
  fraudFlagged: boolean;
  config?: Pick<
    PlatformConfig,
    | 'referralBonusTotalInr'
    | 'referrerShareInr'
    | 'newAgentShareInr'
    | 'referralMinOrderInr'
    | 'referralPayoutDelayDays'
  >;
}

export interface ReferralEligibilityResult {
  eligible: boolean;
  reason: string;
  bonusTotalInr: number;
  referrerShareInr: number;
  newAgentShareInr: number;
}

export function evaluateReferralEligibility(
  input: ReferralEligibilityInput,
): ReferralEligibilityResult {
  const cfg = input.config ?? DEFAULT_PLATFORM_CONFIG;

  if (input.fraudFlagged) {
    return {
      eligible: false,
      reason: 'Account flagged for fraud; referral bonus voided.',
      bonusTotalInr: 0,
      referrerShareInr: 0,
      newAgentShareInr: 0,
    };
  }

  if (input.verifiedOrderCount < 1 || input.verifiedOrderVolumeInr < cfg.referralMinOrderInr) {
    return {
      eligible: false,
      reason: `Requires at least 1 verified order totaling ${formatInr(cfg.referralMinOrderInr)} or more.`,
      bonusTotalInr: cfg.referralBonusTotalInr,
      referrerShareInr: cfg.referrerShareInr,
      newAgentShareInr: cfg.newAgentShareInr,
    };
  }

  if (input.daysSinceFirstVerifiedSale < cfg.referralPayoutDelayDays) {
    const remaining = Math.ceil(cfg.referralPayoutDelayDays - input.daysSinceFirstVerifiedSale);
    return {
      eligible: false,
      reason: `Holding period active: ${remaining} day(s) remaining before payout eligibility.`,
      bonusTotalInr: cfg.referralBonusTotalInr,
      referrerShareInr: cfg.referrerShareInr,
      newAgentShareInr: cfg.newAgentShareInr,
    };
  }

  return {
    eligible: true,
    reason: 'All referral volume and holding-window rules satisfied.',
    bonusTotalInr: cfg.referralBonusTotalInr,
    referrerShareInr: cfg.referrerShareInr,
    newAgentShareInr: cfg.newAgentShareInr,
  };
}

export function generateAgentReferralCode(fullName: string, uid: string): string {
  const cleanName = fullName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'R');
  const cleanUid = uid
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'B');
  return `RB-${cleanName}-${cleanUid}`;
}

export const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;
export const UPI_UTR_REGEX = /^[a-zA-Z0-9]{8,35}$/;

const UPI_HANDLE_PROVIDERS: Record<string, string> = {
  okaxis: 'Google Pay (Axis Bank)',
  okhdfcbank: 'Google Pay (HDFC Bank)',
  okicici: 'Google Pay (ICICI Bank)',
  oksbi: 'Google Pay (SBI)',
  ybl: 'PhonePe (Yes Bank)',
  ibl: 'PhonePe (ICICI Bank)',
  axl: 'PhonePe (Axis Bank)',
  paytm: 'Paytm Payments',
  ptyes: 'Paytm (Yes Bank)',
  pthdfc: 'Paytm (HDFC Bank)',
  ptsbi: 'Paytm (SBI)',
  ptaxis: 'Paytm (Axis Bank)',
  upi: 'BHIM / NPCI UPI',
  apl: 'Amazon Pay (Axis Bank)',
  yapl: 'Amazon Pay (Yes Bank)',
  rapl: 'Amazon Pay (RBL Bank)',
  icici: 'ICICI iMobile',
  hdfcbank: 'HDFC PayZapp',
  sbi: 'SBI YONO',
  axisbank: 'Axis Mobile',
  kotak: 'Kotak Mahindra Bank',
  barodampay: 'Bank of Baroda',
  fbl: 'Federal Bank',
  indus: 'IndusInd Bank',
  jupiteraxis: 'Jupiter (Axis Bank)',
  naviaxis: 'Navi UPI',
  superyes: 'super.money',
};

export function normalizeUpiVpa(vpa: string): string {
  return vpa.trim().toLowerCase();
}

export function isValidUpiVpa(vpa: string): boolean {
  const normalized = normalizeUpiVpa(vpa);
  if (normalized.length < 5 || normalized.length > 97) return false;
  if (normalized.includes('..') || normalized.startsWith('.') || normalized.includes('.@')) {
    return false;
  }
  return UPI_VPA_REGEX.test(normalized);
}

export function detectUpiProvider(vpa: string): string {
  if (!isValidUpiVpa(vpa)) return 'Invalid UPI Handle';
  const handle = normalizeUpiVpa(vpa).split('@')[1] || '';
  return UPI_HANDLE_PROVIDERS[handle] || `NPCI UPI (@${handle})`;
}

export function isValidUpiUtr(utr: string): boolean {
  return UPI_UTR_REGEX.test(utr.trim());
}

export function buildUpiIntentUri(params: {
  pa: string;
  pn: string;
  am: number;
  tn: string;
  tr: string;
}): string {
  const normalizedPa = normalizeUpiVpa(params.pa);
  const amountStr = roundInr(params.am).toFixed(2);
  const query = new URLSearchParams({
    pa: normalizedPa,
    pn: params.pn.trim().slice(0, 60),
    tr: params.tr.trim().slice(0, 35),
    tn: params.tn.trim().slice(0, 80),
    am: amountStr,
    cu: 'INR',
  });
  return `upi://pay?${query.toString()}`;
}

export interface WalletBalanceSnapshot {
  balanceInr: number;
  pendingWithdrawalInr: number;
  totalCreditedInr: number;
  totalDebitedInr: number;
}

export function computeWalletCredit(
  current: WalletBalanceSnapshot,
  amountInr: number,
): WalletBalanceSnapshot {
  const amt = roundInr(amountInr);
  if (amt <= 0) {
    throw new Error('Credit amount must be positive.');
  }
  return {
    balanceInr: roundInr(current.balanceInr + amt),
    pendingWithdrawalInr: roundInr(current.pendingWithdrawalInr),
    totalCreditedInr: roundInr(current.totalCreditedInr + amt),
    totalDebitedInr: roundInr(current.totalDebitedInr),
  };
}

export function computeWalletDebit(
  current: WalletBalanceSnapshot,
  amountInr: number,
): WalletBalanceSnapshot {
  const amt = roundInr(amountInr);
  if (amt <= 0) {
    throw new Error('Debit amount must be positive.');
  }
  if (current.balanceInr < amt) {
    throw new Error('Insufficient wallet balance.');
  }
  return {
    balanceInr: roundInr(current.balanceInr - amt),
    pendingWithdrawalInr: roundInr(Math.max(0, current.pendingWithdrawalInr)),
    totalCreditedInr: roundInr(current.totalCreditedInr),
    totalDebitedInr: roundInr(current.totalDebitedInr + amt),
  };
}

