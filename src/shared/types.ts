export type UserRole = 'customer' | 'seller' | 'agent' | 'admin';

export type AccountStatus = 'active' | 'suspended';

export type MembershipStatus = 'pending_payment' | 'active' | 'expired' | 'suspended';

export type ProductCategory =
  | 'Handloom & Textiles'
  | 'Brass & Metalwork'
  | 'Spices & Tea'
  | 'Leather & Craft'
  | 'Home & Ceramics';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Handloom & Textiles',
  'Brass & Metalwork',
  'Spices & Tea',
  'Leather & Craft',
  'Home & Ceramics',
];

export type ProductStatus = 'active' | 'draft' | 'archived';

export type PaymentPurpose =
  | 'order_checkout'
  | 'seller_membership'
  | 'seller_renewal'
  | 'wallet_topup';

export type PaymentStatus = 'created' | 'verified' | 'failed' | 'refunded';

export type OrderPaymentStatus = 'pending' | 'verified' | 'failed' | 'refunded';

export type OrderStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export type CommissionStatus = 'pending_verification' | 'eligible' | 'paid' | 'reversed';

export type ReferralStatus = 'pending_eligibility' | 'eligible' | 'paid' | 'voided';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  referredByAgentCode?: string;
  status: AccountStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SellerProfile {
  uid: string;
  businessName: string;
  city: string;
  state: string;
  gstin?: string;
  membershipStatus: MembershipStatus;
  membershipExpiresAt?: unknown;
  totalSalesInr: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AgentProfile {
  uid: string;
  fullName: string;
  referralCode: string;
  referredByAgentCode?: string;
  status: AccountStatus;
  totalSalesFacilitatedInr: number;
  totalCommissionEarnedInr: number;
  referralBonusEarnedInr: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Product {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  category: ProductCategory;
  description: string;
  priceInr: number;
  stock: number;
  sku: string;
  imageUrl?: string;
  status: ProductStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface OrderItem {
  productId: string;
  title: string;
  sku: string;
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
}

export interface Order {
  id: string;
  customerId: string;
  sellerId: string;
  agentId?: string;
  agentReferralCode?: string;
  items: OrderItem[];
  subtotalInr: number;
  totalAmountInr: number;
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingPincode: string;
  paymentId?: string;
  paymentStatus: OrderPaymentStatus;
  orderStatus: OrderStatus;
  fraudFlagged: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export type AutomatedPaymentGatewayProvider = 'cashfree';

export type PaymentGatewayProvider = AutomatedPaymentGatewayProvider | 'direct_upi';

export type PaymentVerificationSource =
  | 'pending'
  | 'server_api'
  | 'signed_webhook'
  | 'admin_reconciled';

export interface PaymentRecord {
  id: string;
  payerUid: string;
  purpose: PaymentPurpose;
  referenceId: string;
  gateway: PaymentGatewayProvider;
  gatewayOrderId: string;
  gatewayPaymentId?: string;
  gatewayRefundId?: string;
  verifiedVia?: PaymentVerificationSource;
  amountInr: number;
  currency: 'INR';
  status: PaymentStatus;
  idempotencyKey: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface MembershipRecord {
  id: string;
  sellerId: string;
  planCode: 'ANNUAL_500';
  amountInr: number;
  durationMonths: number;
  paymentId?: string;
  status: 'pending_payment' | 'active' | 'expired';
  startsAt?: unknown;
  endsAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CommissionRecord {
  id: string;
  orderId: string;
  sellerId: string;
  agentId?: string;
  orderAmountInr: number;
  totalRatePct: number;
  agentRatePct: number;
  platformRatePct: number;
  totalCommissionInr: number;
  agentCommissionInr: number;
  platformCommissionInr: number;
  status: CommissionStatus;
  reversalReason?: string;
  idempotencyKey: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ReferralRecord {
  id: string;
  referrerAgentId: string;
  newAgentId: string;
  referralCode: string;
  bonusTotalInr: number;
  referrerShareInr: number;
  newAgentShareInr: number;
  minEligibleOrderInr: number;
  payoutDelayDays: number;
  status: ReferralStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PlatformConfig {
  totalCommissionPct: number;
  agentCommissionPct: number;
  platformCommissionPct: number;
  sellerMembershipFeeInr: number;
  sellerMembershipMonths: number;
  referralBonusTotalInr: number;
  referrerShareInr: number;
  newAgentShareInr: number;
  referralMinOrderInr: number;
  referralPayoutDelayDays: number;
  updatedBy: string;
  updatedAt: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorRole: UserRole | 'system';
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: unknown;
}

export interface ProviderGatewayStatus {
  provider: AutomatedPaymentGatewayProvider;
  configured: boolean;
  checkoutReady: boolean;
  webhookReady: boolean;
  mode: 'live' | 'test' | 'sandbox' | 'unconfigured';
  missingEnvVars: string[];
  webhookPath: string;
}

export interface GatewayStatus {
  configured: boolean;
  provider: AutomatedPaymentGatewayProvider;
  activeProviders: AutomatedPaymentGatewayProvider[];
  keyIdPresent: boolean;
  keySecretPresent: boolean;
  webhookSecretPresent: boolean;
  mode: 'live' | 'test' | 'sandbox' | 'unconfigured';
  missingEnvVars: string[];
  providers: {
    cashfree: ProviderGatewayStatus;
  };
}

export interface GatewayWebhookEventSummary {
  eventId: string;
  provider: PaymentGatewayProvider;
  event: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  gatewayRefundId?: string;
  amountInr?: number;
  status?: string;
  method?: string;
  verifiedAt: string;
}



export type WalletStatus = 'pending_activation' | 'active' | 'frozen';

export type WalletTransactionType =
  | 'topup_request'
  | 'credit_commission'
  | 'credit_referral'
  | 'credit_refund'
  | 'credit_topup'
  | 'debit_order'
  | 'debit_membership'
  | 'withdrawal_request'
  | 'withdrawal_paid';

export type WalletTransactionStatus =
  | 'pending_verification'
  | 'completed'
  | 'rejected'
  | 'reversed';

export type WalletReferenceType =
  | 'order'
  | 'membership'
  | 'commission'
  | 'referral'
  | 'upi_topup'
  | 'upi_withdrawal'
  | 'adjustment';

export interface WalletProfile {
  uid: string;
  status: WalletStatus;
  balanceInr: number;
  pendingWithdrawalInr: number;
  totalCreditedInr: number;
  totalDebitedInr: number;
  upiId?: string;
  upiHolderName?: string;
  upiVerified: boolean;
  activatedAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface WalletTransaction {
  id: string;
  walletUid: string;
  type: WalletTransactionType;
  direction: 'credit' | 'debit';
  amountInr: number;
  status: WalletTransactionStatus;
  upiId?: string;
  utrReference?: string;
  paymentId?: string;
  referenceType: WalletReferenceType;
  referenceId?: string;
  note: string;
  idempotencyKey: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UpiConfigStatus {
  configured: boolean;
  merchantUpiVpa?: string;
  merchantUpiName: string;
  bankLabel?: string;
  qrImagePath?: string;
  source?: 'env' | 'owner_default';
  missingEnvVars: string[];
  cashfreeUpiReady: boolean;
}

export interface UpiValidationResult {
  valid: boolean;
  normalizedVpa: string;
  providerName: string;
  reason?: string;
}

export interface UpiIntentResult {
  uri: string;
  merchantUpiVpa: string;
  merchantUpiName: string;
  amountInr: number;
  transactionRef: string;
  note: string;
}

