import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  calculateOrderCommission,
  computeMembershipWindow,
  computeWalletCredit,
  computeWalletDebit,
  DEFAULT_PLATFORM_CONFIG,
  generateAgentReferralCode,
  isValidUpiUtr,
  isValidUpiVpa,
  normalizeUpiVpa,
  roundInr,
} from '../shared/businessRules';
import type {
  AgentProfile,
  AuditLogEntry,
  CommissionRecord,
  MembershipRecord,
  Order,
  OrderItem,
  OrderStatus,
  PaymentGatewayProvider,
  PaymentPurpose,
  PaymentRecord,
  PaymentVerificationSource,
  PlatformConfig,
  Product,
  ProductCategory,
  ProductStatus,
  ReferralRecord,
  SellerProfile,
  UserProfile,
  UserRole,
  WalletProfile,
  WalletReferenceType,
  WalletStatus,
  WalletTransaction,
  WalletTransactionType,
} from '../shared/types';

function makeSafeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function logAuditEvent(params: {
  actorUid: string;
  actorRole: UserRole | 'system';
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const id = makeSafeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      actorUid: params.actorUid.slice(0, 128),
      actorRole: params.actorRole,
      action: params.action.slice(0, 80),
      targetType: params.targetType.slice(0, 40),
      targetId: params.targetId.slice(0, 128),
      summary: params.summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function registerUserProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: 'customer' | 'seller' | 'agent';
  referredByAgentCode?: string;
  businessName?: string;
  city?: string;
  state?: string;
  gstin?: string;
}): Promise<UserProfile> {
  const cleanName = params.displayName.trim().slice(0, 80);
  const cleanPhone = params.phone?.trim().slice(0, 20);
  const cleanRefCode = params.referredByAgentCode?.trim().toUpperCase().slice(0, 24);

  const userPayload: Record<string, unknown> = {
    uid: params.uid,
    displayName: cleanName,
    email: params.email.trim().slice(0, 160),
    role: params.role,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanPhone && cleanPhone.length >= 10) {
    userPayload.phone = cleanPhone;
  }
  if (cleanRefCode) {
    userPayload.referredByAgentCode = cleanRefCode;
  }

  try {
    await setDoc(doc(db, 'users', params.uid), userPayload);

    if (params.role === 'seller') {
      const sellerPayload: Record<string, unknown> = {
        uid: params.uid,
        businessName: (params.businessName || cleanName).trim().slice(0, 120),
        city: (params.city || '').trim().slice(0, 80),
        state: (params.state || '').trim().slice(0, 80),
        membershipStatus: 'pending_payment',
        totalSalesInr: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.gstin?.trim()) {
        sellerPayload.gstin = params.gstin.trim().toUpperCase().slice(0, 20);
      }
      await setDoc(doc(db, 'sellers', params.uid), sellerPayload);
    }

    if (params.role === 'agent') {
      const referralCode = generateAgentReferralCode(cleanName, params.uid);
      const agentPayload: Record<string, unknown> = {
        uid: params.uid,
        fullName: cleanName,
        referralCode,
        status: 'active',
        totalSalesFacilitatedInr: 0,
        totalCommissionEarnedInr: 0,
        referralBonusEarnedInr: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanRefCode) {
        agentPayload.referredByAgentCode = cleanRefCode;
      }
      await setDoc(doc(db, 'agents', params.uid), agentPayload);
    }

    await logAuditEvent({
      actorUid: params.uid,
      actorRole: params.role,
      action: 'ACCOUNT_REGISTERED',
      targetType: 'user',
      targetId: params.uid,
      summary: `Registered ${params.role} account for ${params.email}`,
    });

    const created = await getUserProfile(params.uid);
    return created!;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function getSellerProfile(uid: string): Promise<SellerProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'sellers', uid));
    return snap.exists() ? (snap.data() as SellerProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sellers/${uid}`);
  }
}

export async function updateSellerBusinessProfile(
  uid: string,
  updates: { businessName: string; city: string; state: string; gstin?: string },
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      businessName: updates.businessName.trim().slice(0, 120),
      city: updates.city.trim().slice(0, 80),
      state: updates.state.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    };
    if (updates.gstin?.trim()) {
      payload.gstin = updates.gstin.trim().toUpperCase().slice(0, 20);
    }
    await updateDoc(doc(db, 'sellers', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sellers/${uid}`);
  }
}

export async function getAgentProfile(uid: string): Promise<AgentProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'agents', uid));
    return snap.exists() ? (snap.data() as AgentProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `agents/${uid}`);
  }
}

import { toMillis } from '../shared/businessRules';

function sortByCreatedAtDesc<T extends { createdAt?: unknown }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (toMillis(b.createdAt) ?? 0) - (toMillis(a.createdAt) ?? 0));
}

export async function listActiveProducts(category?: ProductCategory): Promise<Product[]> {
  try {
    const q = query(
      collection(db, 'products'),
      where('status', '==', 'active'),
      limit(100),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }));
    const filtered = category ? items.filter((item) => item.category === category) : items;
    return sortByCreatedAtDesc(filtered);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
  }
}

export async function listSellerProducts(sellerId: string): Promise<Product[]> {
  try {
    const q = query(
      collection(db, 'products'),
      where('sellerId', '==', sellerId),
      limit(100),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
  }
}

export async function createProduct(params: {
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
}): Promise<string> {
  const id = makeSafeId('prd');
  try {
    const payload: Record<string, unknown> = {
      sellerId: params.sellerId,
      sellerName: params.sellerName.trim().slice(0, 120),
      title: params.title.trim().slice(0, 140),
      category: params.category,
      description: params.description.trim().slice(0, 2000),
      priceInr: Number(params.priceInr),
      stock: Math.max(0, Math.floor(Number(params.stock))),
      sku: params.sku.trim().toUpperCase().slice(0, 48),
      status: params.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.imageUrl?.trim()) {
      payload.imageUrl = params.imageUrl.trim().slice(0, 500);
    }
    await setDoc(doc(db, 'products', id), payload);
    await logAuditEvent({
      actorUid: params.sellerId,
      actorRole: 'seller',
      action: 'PRODUCT_CREATED',
      targetType: 'product',
      targetId: id,
      summary: `Listed product "${payload.title}" (${payload.sku}) at ₹${payload.priceInr}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProduct(
  productId: string,
  sellerId: string,
  updates: {
    title: string;
    category: ProductCategory;
    description: string;
    priceInr: number;
    stock: number;
    sku: string;
    imageUrl?: string;
    status: ProductStatus;
  },
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      title: updates.title.trim().slice(0, 140),
      category: updates.category,
      description: updates.description.trim().slice(0, 2000),
      priceInr: Number(updates.priceInr),
      stock: Math.max(0, Math.floor(Number(updates.stock))),
      sku: updates.sku.trim().toUpperCase().slice(0, 48),
      status: updates.status,
      updatedAt: serverTimestamp(),
    };
    if (updates.imageUrl?.trim()) {
      payload.imageUrl = updates.imageUrl.trim().slice(0, 500);
    }
    await updateDoc(doc(db, 'products', productId), payload);
    await logAuditEvent({
      actorUid: sellerId,
      actorRole: 'seller',
      action: 'PRODUCT_UPDATED',
      targetType: 'product',
      targetId: productId,
      summary: `Updated product "${payload.title}" (stock: ${payload.stock}, status: ${payload.status})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function removeProduct(productId: string, actorUid: string, actorRole: UserRole): Promise<void> {
  try {
    await deleteDoc(doc(db, 'products', productId));
    await logAuditEvent({
      actorUid,
      actorRole,
      action: 'PRODUCT_DELETED',
      targetType: 'product',
      targetId: productId,
      summary: `Deleted product ${productId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function createOrder(params: {
  customerId: string;
  sellerId: string;
  agentReferralCode?: string;
  items: OrderItem[];
  subtotalInr: number;
  totalAmountInr: number;
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingPincode: string;
}): Promise<string> {
  const id = makeSafeId('ord');
  try {
    const payload: Record<string, unknown> = {
      customerId: params.customerId,
      sellerId: params.sellerId,
      items: params.items.slice(0, 25),
      subtotalInr: params.subtotalInr,
      totalAmountInr: params.totalAmountInr,
      shippingName: params.shippingName.trim().slice(0, 100),
      shippingPhone: params.shippingPhone.trim().slice(0, 20),
      shippingAddress: params.shippingAddress.trim().slice(0, 300),
      shippingPincode: params.shippingPincode.trim(),
      paymentStatus: 'pending',
      orderStatus: 'pending_payment',
      fraudFlagged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.agentReferralCode?.trim()) {
      payload.agentReferralCode = params.agentReferralCode.trim().toUpperCase().slice(0, 24);
    }
    await setDoc(doc(db, 'orders', id), payload);
    await logAuditEvent({
      actorUid: params.customerId,
      actorRole: 'customer',
      action: 'ORDER_CREATED',
      targetType: 'order',
      targetId: id,
      summary: `Created pending-payment order for ₹${params.totalAmountInr}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${id}`);
  }
}

export async function listCustomerOrders(customerId: string): Promise<Order[]> {
  try {
    const q = query(
      collection(db, 'orders'),
      where('customerId', '==', customerId),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

export async function listSellerOrders(sellerId: string): Promise<Order[]> {
  try {
    const q = query(
      collection(db, 'orders'),
      where('sellerId', '==', sellerId),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

export async function listAgentOrders(agentId: string): Promise<Order[]> {
  try {
    const q = query(
      collection(db, 'orders'),
      where('agentId', '==', agentId),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

export async function updateOrderFulfillmentStatus(
  orderId: string,
  actorUid: string,
  actorRole: UserRole,
  nextStatus: OrderStatus,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      orderStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid,
      actorRole,
      action: 'ORDER_STATUS_UPDATED',
      targetType: 'order',
      targetId: orderId,
      summary: `Order ${orderId} status updated to ${nextStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function createPaymentIntentRecord(params: {
  payerUid: string;
  purpose: PaymentPurpose;
  referenceId: string;
  gateway: PaymentGatewayProvider;
  gatewayOrderId: string;
  gatewayPaymentId?: string;
  amountInr: number;
  idempotencyKey: string;
}): Promise<string> {
  const id = makeSafeId('pay');
  try {
    const payload: Record<string, unknown> = {
      payerUid: params.payerUid,
      purpose: params.purpose,
      referenceId: params.referenceId,
      gateway: params.gateway,
      gatewayOrderId: params.gatewayOrderId,
      verifiedVia: 'pending',
      amountInr: params.amountInr,
      currency: 'INR',
      status: 'created',
      idempotencyKey: params.idempotencyKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.gatewayPaymentId?.trim()) {
      payload.gatewayPaymentId = params.gatewayPaymentId.trim().slice(0, 128);
    }
    await setDoc(doc(db, 'payments', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `payments/${id}`);
  }
}

export async function adminVerifyPaymentRecord(params: {
  adminUid: string;
  paymentId: string;
  gatewayPaymentId?: string;
  verifiedVia: PaymentVerificationSource;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'payments', params.paymentId), {
      status: 'verified',
      verifiedVia: params.verifiedVia,
      ...(params.gatewayPaymentId ? { gatewayPaymentId: params.gatewayPaymentId } : {}),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'PAYMENT_VERIFIED',
      targetType: 'payment',
      targetId: params.paymentId,
      summary: `Payment ${params.paymentId} marked verified via ${params.verifiedVia}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${params.paymentId}`);
  }
}

export async function adminMarkPaymentRefunded(params: {
  adminUid: string;
  paymentId: string;
  gatewayRefundId?: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'payments', params.paymentId), {
      status: 'refunded',
      ...(params.gatewayRefundId ? { gatewayRefundId: params.gatewayRefundId } : {}),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'PAYMENT_REFUNDED',
      targetType: 'payment',
      targetId: params.paymentId,
      summary: `Payment ${params.paymentId} marked refunded (${params.gatewayRefundId || 'manual'})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${params.paymentId}`);
  }
}

export async function createMembershipRecord(sellerId: string): Promise<string> {
  const id = makeSafeId('mem');
  try {
    await setDoc(doc(db, 'memberships', id), {
      sellerId,
      planCode: 'ANNUAL_500',
      amountInr: 500,
      durationMonths: 12,
      status: 'pending_payment',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: sellerId,
      actorRole: 'seller',
      action: 'MEMBERSHIP_INITIATED',
      targetType: 'membership',
      targetId: id,
      summary: `Initiated ₹500 annual seller membership request ${id}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `memberships/${id}`);
  }
}

export async function listSellerMemberships(sellerId: string): Promise<MembershipRecord[]> {
  try {
    const q = query(
      collection(db, 'memberships'),
      where('sellerId', '==', sellerId),
      limit(20),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MembershipRecord, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'memberships');
  }
}

export async function listUserPayments(payerUid: string): Promise<PaymentRecord[]> {
  try {
    const q = query(
      collection(db, 'payments'),
      where('payerUid', '==', payerUid),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payments');
  }
}

export async function listAgentCommissions(agentId: string): Promise<CommissionRecord[]> {
  try {
    const q = query(
      collection(db, 'commissions'),
      where('agentId', '==', agentId),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommissionRecord, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'commissions');
  }
}

export async function listAgentReferrals(agentId: string): Promise<ReferralRecord[]> {
  try {
    const q1 = query(
      collection(db, 'referrals'),
      where('referrerAgentId', '==', agentId),
      limit(25),
    );
    const q2 = query(
      collection(db, 'referrals'),
      where('newAgentId', '==', agentId),
      limit(25),
    );
    const [s1, s2] = await Promise.all([getDocs(q1), getDocs(q2)]);
    const map = new Map<string, ReferralRecord>();
    for (const d of [...s1.docs, ...s2.docs]) {
      map.set(d.id, { id: d.id, ...(d.data() as Omit<ReferralRecord, 'id'>) });
    }
    return sortByCreatedAtDesc(Array.from(map.values()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'referrals');
  }
}

export async function getPlatformConfig(): Promise<PlatformConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'commissionRules'));
    return snap.exists() ? (snap.data() as PlatformConfig) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'platformConfig/commissionRules');
  }
}

// --- Admin Operations ---
export async function adminFetchAllData(): Promise<{
  users: UserProfile[];
  sellers: SellerProfile[];
  agents: AgentProfile[];
  products: Product[];
  orders: Order[];
  payments: PaymentRecord[];
  memberships: MembershipRecord[];
  commissions: CommissionRecord[];
  referrals: ReferralRecord[];
  auditLogs: AuditLogEntry[];
  wallets: WalletProfile[];
  walletTransactions: WalletTransaction[];
  config: PlatformConfig | null;
}> {
  try {
    const [u, s, a, p, o, pay, m, c, r, aud, wal, wtx, cfg] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'sellers'), limit(100))),
      getDocs(query(collection(db, 'agents'), limit(100))),
      getDocs(query(collection(db, 'products'), limit(100))),
      getDocs(query(collection(db, 'orders'), limit(100))),
      getDocs(query(collection(db, 'payments'), limit(100))),
      getDocs(query(collection(db, 'memberships'), limit(100))),
      getDocs(query(collection(db, 'commissions'), limit(100))),
      getDocs(query(collection(db, 'referrals'), limit(100))),
      getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'wallets'), limit(100))),
      getDocs(query(collection(db, 'walletTransactions'), limit(150))),
      getDoc(doc(db, 'platformConfig', 'commissionRules')),
    ]);

    return {
      users: u.docs.map((d) => d.data() as UserProfile),
      sellers: s.docs.map((d) => d.data() as SellerProfile),
      agents: a.docs.map((d) => d.data() as AgentProfile),
      products: p.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) })),
      orders: o.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })),
      payments: pay.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) })),
      memberships: m.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MembershipRecord, 'id'>) })),
      commissions: c.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommissionRecord, 'id'>) })),
      referrals: r.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReferralRecord, 'id'>) })),
      auditLogs: aud.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) })),
      wallets: wal.docs.map((d) => d.data() as WalletProfile),
      walletTransactions: sortByCreatedAtDesc(
        wtx.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WalletTransaction, 'id'>) })),
      ),
      config: cfg.exists() ? (cfg.data() as PlatformConfig) : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin/all');
  }
}

export async function adminSavePlatformConfig(
  adminUid: string,
  config: Omit<PlatformConfig, 'updatedBy' | 'updatedAt'>,
): Promise<void> {
  try {
    await setDoc(doc(db, 'platformConfig', 'commissionRules'), {
      ...config,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: adminUid,
      actorRole: 'admin',
      action: 'CONFIG_UPDATED',
      targetType: 'platformConfig',
      targetId: 'commissionRules',
      summary: `Updated rules: ${config.totalCommissionPct}% total (${config.agentCommissionPct}% agent / ${config.platformCommissionPct}% platform), ₹${config.referralBonusTotalInr} referral`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformConfig/commissionRules');
  }
}

export async function adminVerifyAndActivateMembership(params: {
  adminUid: string;
  sellerId: string;
  membershipId: string;
  paymentId?: string;
  currentExpiresAt?: unknown;
}): Promise<void> {
  const { startsAt, endsAt } = computeMembershipWindow(
    params.currentExpiresAt,
    Date.now(),
    DEFAULT_PLATFORM_CONFIG.sellerMembershipMonths,
  );
  try {
    await updateDoc(doc(db, 'sellers', params.sellerId), {
      membershipStatus: 'active',
      membershipExpiresAt: Timestamp.fromDate(endsAt),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'memberships', params.membershipId), {
      status: 'active',
      paymentId: params.paymentId || 'admin_verified',
      startsAt: Timestamp.fromDate(startsAt),
      endsAt: Timestamp.fromDate(endsAt),
      updatedAt: serverTimestamp(),
    });
    if (params.paymentId) {
      await updateDoc(doc(db, 'payments', params.paymentId), {
        status: 'verified',
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'MEMBERSHIP_ACTIVATED',
      targetType: 'seller',
      targetId: params.sellerId,
      summary: `Activated 12-month membership (${params.membershipId}) until ${endsAt.toISOString().slice(0, 10)}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `memberships/${params.membershipId}`);
  }
}

export async function adminExpireSellerMembership(
  adminUid: string,
  sellerId: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'sellers', sellerId), {
      membershipStatus: 'expired',
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: adminUid,
      actorRole: 'admin',
      action: 'MEMBERSHIP_EXPIRED',
      targetType: 'seller',
      targetId: sellerId,
      summary: `Marked seller ${sellerId} membership expired`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sellers/${sellerId}`);
  }
}

export async function adminVerifyOrderAndRecordCommission(params: {
  adminUid: string;
  order: Order;
  agentId?: string;
  config: Omit<PlatformConfig, 'updatedBy' | 'updatedAt'>;
}): Promise<void> {
  const { order, adminUid, agentId, config } = params;
  const calc = calculateOrderCommission({
    orderAmountInr: order.totalAmountInr,
    hasAgent: Boolean(agentId),
    paymentStatus: 'verified',
    orderStatus: 'confirmed',
    fraudFlagged: order.fraudFlagged,
    config,
  });

  try {
    await updateDoc(doc(db, 'orders', order.id), {
      paymentStatus: 'verified',
      orderStatus: 'confirmed',
      ...(agentId ? { agentId } : {}),
      updatedAt: serverTimestamp(),
    });

    const commissionId = `comm_${order.id}`;
    await setDoc(doc(db, 'commissions', commissionId), {
      orderId: order.id,
      sellerId: order.sellerId,
      ...(agentId ? { agentId } : {}),
      orderAmountInr: order.totalAmountInr,
      totalRatePct: calc.totalRatePct,
      agentRatePct: calc.agentRatePct,
      platformRatePct: calc.platformRatePct,
      totalCommissionInr: calc.totalCommissionInr,
      agentCommissionInr: calc.agentCommissionInr,
      platformCommissionInr: calc.platformCommissionInr,
      status: calc.status,
      idempotencyKey: `idem_comm_${order.id}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logAuditEvent({
      actorUid: adminUid,
      actorRole: 'admin',
      action: 'ORDER_VERIFIED_COMMISSION_LOGGED',
      targetType: 'order',
      targetId: order.id,
      summary: `Verified order ${order.id} (₹${order.totalAmountInr}); logged commission ₹${calc.totalCommissionInr} (Agent ₹${calc.agentCommissionInr}, Platform ₹${calc.platformCommissionInr})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${order.id}`);
  }
}

export async function adminRefundOrderAndReverseCommission(params: {
  adminUid: string;
  order: Order;
  reason: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', params.order.id), {
      paymentStatus: 'refunded',
      orderStatus: 'refunded',
      updatedAt: serverTimestamp(),
    });

    const commissionRef = doc(db, 'commissions', `comm_${params.order.id}`);
    const commSnap = await getDoc(commissionRef);
    if (commSnap.exists()) {
      await updateDoc(commissionRef, {
        status: 'reversed',
        reversalReason: params.reason.trim().slice(0, 200) || 'Order refunded/cancelled',
        updatedAt: serverTimestamp(),
      });
    }

    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'ORDER_REFUNDED_COMMISSION_REVERSED',
      targetType: 'order',
      targetId: params.order.id,
      summary: `Refunded order ${params.order.id} and reversed commission: ${params.reason}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${params.order.id}`);
  }
}

export async function adminToggleOrderFraud(
  adminUid: string,
  orderId: string,
  fraudFlagged: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      fraudFlagged,
      updatedAt: serverTimestamp(),
    });
    if (fraudFlagged) {
      const commRef = doc(db, 'commissions', `comm_${orderId}`);
      const commSnap = await getDoc(commRef);
      if (commSnap.exists()) {
        await updateDoc(commRef, {
          status: 'reversed',
          reversalReason: 'Order flagged for fraud review',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await logAuditEvent({
      actorUid: adminUid,
      actorRole: 'admin',
      action: fraudFlagged ? 'ORDER_FLAGGED_FRAUD' : 'ORDER_FRAUD_CLEARED',
      targetType: 'order',
      targetId: orderId,
      summary: `${fraudFlagged ? 'Flagged' : 'Cleared'} fraud status on order ${orderId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function adminCreateOrUpdateReferralBonus(params: {
  adminUid: string;
  referrerAgentId: string;
  newAgentId: string;
  referralCode: string;
  config: Omit<PlatformConfig, 'updatedBy' | 'updatedAt'>;
  status: 'pending_eligibility' | 'eligible' | 'paid' | 'voided';
}): Promise<void> {
  const id = `ref_${params.newAgentId}`;
  try {
    const refDoc = doc(db, 'referrals', id);
    const existingSnap = await getDoc(refDoc);
    if (existingSnap.exists()) {
      await updateDoc(refDoc, {
        status: params.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(refDoc, {
        referrerAgentId: params.referrerAgentId,
        newAgentId: params.newAgentId,
        referralCode: params.referralCode,
        bonusTotalInr: params.config.referralBonusTotalInr,
        referrerShareInr: params.config.referrerShareInr,
        newAgentShareInr: params.config.newAgentShareInr,
        minEligibleOrderInr: params.config.referralMinOrderInr,
        payoutDelayDays: params.config.referralPayoutDelayDays,
        status: params.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'REFERRAL_BONUS_UPDATED',
      targetType: 'referral',
      targetId: id,
      summary: `Referral bonus ${id} set to ${params.status} (₹${params.config.referrerShareInr} + ₹${params.config.newAgentShareInr})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `referrals/${id}`);
  }
}

export async function adminUpdateUserStatus(
  adminUid: string,
  targetUid: string,
  status: 'active' | 'suspended',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: adminUid,
      actorRole: 'admin',
      action: 'USER_STATUS_CHANGED',
      targetType: 'user',
      targetId: targetUid,
      summary: `Updated user ${targetUid} status to ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminMarkCommissionPaid(adminUid: string, commissionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'commissions', commissionId), {
      status: 'paid',
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: adminUid,
      actorRole: 'admin',
      action: 'COMMISSION_PAID',
      targetType: 'commission',
      targetId: commissionId,
      summary: `Marked commission ${commissionId} as paid`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `commissions/${commissionId}`);
  }
}

// --- Wallet & UPI Operations ---
export async function getWalletProfile(uid: string): Promise<WalletProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'wallets', uid));
    return snap.exists() ? (snap.data() as WalletProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `wallets/${uid}`);
  }
}

export async function activateUserWallet(
  uid: string,
  actorRole: UserRole,
  initialUpi?: { upiId?: string; upiHolderName?: string },
): Promise<WalletProfile> {
  const walletRef = doc(db, 'wallets', uid);
  try {
    const existing = await getDoc(walletRef);
    if (existing.exists()) {
      const current = existing.data() as WalletProfile;
      if (current.status === 'pending_activation') {
        await updateDoc(walletRef, {
          status: 'active',
          activatedAt: serverTimestamp(),
          upiVerified: false,
          updatedAt: serverTimestamp(),
        });
        await logAuditEvent({
          actorUid: uid,
          actorRole,
          action: 'WALLET_ACTIVATED',
          targetType: 'wallet',
          targetId: uid,
          summary: `Activated RojgarBazar wallet for ${uid}`,
        });
      }
      const refreshed = await getDoc(walletRef);
      return refreshed.data() as WalletProfile;
    }

    const payload: Record<string, unknown> = {
      uid,
      status: 'active',
      balanceInr: 0,
      pendingWithdrawalInr: 0,
      totalCreditedInr: 0,
      totalDebitedInr: 0,
      upiVerified: false,
      activatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (initialUpi?.upiId && isValidUpiVpa(initialUpi.upiId)) {
      payload.upiId = normalizeUpiVpa(initialUpi.upiId);
    }
    if (initialUpi?.upiHolderName && initialUpi.upiHolderName.trim().length >= 2) {
      payload.upiHolderName = initialUpi.upiHolderName.trim().slice(0, 80);
    }

    await setDoc(walletRef, payload);
    await logAuditEvent({
      actorUid: uid,
      actorRole,
      action: 'WALLET_ACTIVATED',
      targetType: 'wallet',
      targetId: uid,
      summary: `Created and activated RojgarBazar INR wallet${payload.upiId ? ` with UPI ${payload.upiId}` : ''}`,
    });
    const created = await getDoc(walletRef);
    return created.data() as WalletProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wallets/${uid}`);
  }
}

export async function activateAdminTreasuryWallet(params: {
  adminUid: string;
  upiId: string;
  upiHolderName: string;
}): Promise<WalletProfile> {
  const normalized = normalizeUpiVpa(params.upiId);
  if (!isValidUpiVpa(normalized)) {
    throw new Error('Enter a valid receiving UPI ID (e.g. yadavshyamveer2738@ibl).');
  }
  const cleanHolder = params.upiHolderName.trim().slice(0, 80);
  if (cleanHolder.length < 2) {
    throw new Error('Enter the wallet holder name (minimum 2 characters).');
  }
  const walletRef = doc(db, 'wallets', params.adminUid);
  try {
    const snap = await getDoc(walletRef);
    if (!snap.exists()) {
      await setDoc(walletRef, {
        uid: params.adminUid,
        status: 'active',
        balanceInr: 0,
        pendingWithdrawalInr: 0,
        totalCreditedInr: 0,
        totalDebitedInr: 0,
        upiId: normalized,
        upiHolderName: cleanHolder,
        upiVerified: false,
        activatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const existingData = snap.exists() ? (snap.data() as WalletProfile) : null;
    await updateDoc(walletRef, {
      status: 'active',
      upiId: normalized,
      upiHolderName: cleanHolder,
      upiVerified: true,
      ...(!existingData?.activatedAt ? { activatedAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'ADMIN_WALLET_ACTIVATED',
      targetType: 'wallet',
      targetId: params.adminUid,
      summary: `Activated and verified Admin wallet for ${cleanHolder} (${normalized})`,
    });
    const refreshed = await getDoc(walletRef);
    return refreshed.data() as WalletProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wallets/${params.adminUid}`);
  }
}

export async function updateWalletUpiDetails(params: {
  uid: string;
  actorRole: UserRole;
  upiId: string;
  upiHolderName: string;
}): Promise<void> {
  const normalized = normalizeUpiVpa(params.upiId);
  if (!isValidUpiVpa(normalized)) {
    throw new Error('Please enter a valid UPI ID (example: name@okaxis).');
  }
  const cleanHolder = params.upiHolderName.trim().slice(0, 80);
  if (cleanHolder.length < 2) {
    throw new Error('Please enter the bank account holder name for this UPI ID.');
  }
  try {
    await updateDoc(doc(db, 'wallets', params.uid), {
      upiId: normalized,
      upiHolderName: cleanHolder,
      upiVerified: false,
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.uid,
      actorRole: params.actorRole,
      action: 'WALLET_UPI_UPDATED',
      targetType: 'wallet',
      targetId: params.uid,
      summary: `Linked public UPI ID ${normalized} (pending verification)`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `wallets/${params.uid}`);
  }
}

export async function listWalletTransactions(walletUid: string): Promise<WalletTransaction[]> {
  try {
    const q = query(
      collection(db, 'walletTransactions'),
      where('walletUid', '==', walletUid),
      limit(100),
    );
    const snap = await getDocs(q);
    return sortByCreatedAtDesc(
      snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WalletTransaction, 'id'>) })),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'walletTransactions');
  }
}

export async function createWalletTopupRequest(params: {
  walletUid: string;
  actorRole: UserRole;
  amountInr: number;
  upiId?: string;
  utrReference?: string;
  paymentId?: string;
  referenceId?: string;
  note: string;
  idempotencyKey?: string;
}): Promise<string> {
  const amount = roundInr(params.amountInr);
  if (amount < 10 || amount > 100000) {
    throw new Error('Top-up amount must be between ₹10 and ₹1,00,000.');
  }
  if (params.utrReference && !isValidUpiUtr(params.utrReference)) {
    throw new Error('UTR / UPI reference must be 8–35 alphanumeric characters.');
  }
  const id = makeSafeId('wtx');
  const payload: Record<string, unknown> = {
    walletUid: params.walletUid,
    type: 'topup_request',
    direction: 'credit',
    amountInr: amount,
    status: 'pending_verification',
    referenceType: 'upi_topup',
    note: params.note.trim().slice(0, 240),
    idempotencyKey: (params.idempotencyKey || `topup_${id}`).slice(0, 128),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.upiId && isValidUpiVpa(params.upiId)) {
    payload.upiId = normalizeUpiVpa(params.upiId);
  }
  if (params.utrReference?.trim()) {
    payload.utrReference = params.utrReference.trim().toUpperCase().slice(0, 35);
  }
  if (params.paymentId?.trim()) {
    payload.paymentId = params.paymentId.trim().slice(0, 128);
  }
  if (params.referenceId?.trim()) {
    payload.referenceId = params.referenceId.trim().slice(0, 128);
  }
  try {
    await setDoc(doc(db, 'walletTransactions', id), payload);
    await logAuditEvent({
      actorUid: params.walletUid,
      actorRole: params.actorRole,
      action: 'WALLET_TOPUP_REQUESTED',
      targetType: 'walletTransaction',
      targetId: id,
      summary: `Requested ₹${amount} wallet top-up${payload.utrReference ? ` (UTR ${payload.utrReference})` : ''}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `walletTransactions/${id}`);
  }
}

export async function createWalletWithdrawalRequest(params: {
  walletUid: string;
  actorRole: UserRole;
  amountInr: number;
  upiId: string;
  note?: string;
}): Promise<string> {
  const amount = roundInr(params.amountInr);
  if (amount < 10 || amount > 100000) {
    throw new Error('Withdrawal amount must be between ₹10 and ₹1,00,000.');
  }
  const normalized = normalizeUpiVpa(params.upiId);
  if (!isValidUpiVpa(normalized)) {
    throw new Error('Link a valid UPI ID before requesting a withdrawal.');
  }
  const id = makeSafeId('wtx');
  try {
    await setDoc(doc(db, 'walletTransactions', id), {
      walletUid: params.walletUid,
      type: 'withdrawal_request',
      direction: 'debit',
      amountInr: amount,
      status: 'pending_verification',
      upiId: normalized,
      referenceType: 'upi_withdrawal',
      note: (params.note?.trim() || `UPI withdrawal request to ${normalized}`).slice(0, 240),
      idempotencyKey: `wd_${id}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.walletUid,
      actorRole: params.actorRole,
      action: 'WALLET_WITHDRAWAL_REQUESTED',
      targetType: 'walletTransaction',
      targetId: id,
      summary: `Requested ₹${amount} withdrawal to UPI ${normalized}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `walletTransactions/${id}`);
  }
}

export async function adminSetWalletStatusAndUpiVerified(params: {
  adminUid: string;
  targetUid: string;
  status?: WalletStatus;
  upiVerified?: boolean;
}): Promise<void> {
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (params.status) updates.status = params.status;
  if (typeof params.upiVerified === 'boolean') updates.upiVerified = params.upiVerified;
  try {
    await updateDoc(doc(db, 'wallets', params.targetUid), updates);
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'WALLET_ADMIN_UPDATED',
      targetType: 'wallet',
      targetId: params.targetUid,
      summary: `Updated wallet ${params.targetUid} (${JSON.stringify({ status: params.status, upiVerified: params.upiVerified })})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `wallets/${params.targetUid}`);
  }
}

export async function adminProcessWalletTransaction(params: {
  adminUid: string;
  txn: WalletTransaction;
  decision: 'approve' | 'reject';
  note?: string;
}): Promise<void> {
  const txnRef = doc(db, 'walletTransactions', params.txn.id);
  const walletRef = doc(db, 'wallets', params.txn.walletUid);
  try {
    if (params.decision === 'reject') {
      await updateDoc(txnRef, {
        status: 'rejected',
        note: (params.note?.trim() || `${params.txn.note} (Rejected by Admin)`).slice(0, 240),
        updatedAt: serverTimestamp(),
      });
      await logAuditEvent({
        actorUid: params.adminUid,
        actorRole: 'admin',
        action: 'WALLET_TXN_REJECTED',
        targetType: 'walletTransaction',
        targetId: params.txn.id,
        summary: `Rejected wallet transaction ${params.txn.id} (₹${params.txn.amountInr})`,
      });
      return;
    }

    const walletSnap = await getDoc(walletRef);
    if (!walletSnap.exists()) {
      throw new Error('Target wallet document does not exist.');
    }
    const wallet = walletSnap.data() as WalletProfile;
    const nextSnapshot =
      params.txn.direction === 'credit'
        ? computeWalletCredit(wallet, params.txn.amountInr)
        : computeWalletDebit(wallet, params.txn.amountInr);

    await updateDoc(walletRef, {
      ...nextSnapshot,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(txnRef, {
      status: 'completed',
      note: (params.note?.trim() || `${params.txn.note} (Verified & settled)`).slice(0, 240),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action:
        params.txn.direction === 'credit' ? 'WALLET_TOPUP_APPROVED' : 'WALLET_WITHDRAWAL_PAID',
      targetType: 'walletTransaction',
      targetId: params.txn.id,
      summary: `Approved ${params.txn.direction} of ₹${params.txn.amountInr} for wallet ${params.txn.walletUid}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `walletTransactions/${params.txn.id}`);
  }
}

export async function adminCreditWalletDirect(params: {
  adminUid: string;
  targetUid: string;
  amountInr: number;
  type: Extract<WalletTransactionType, 'credit_commission' | 'credit_referral' | 'credit_refund' | 'credit_topup'>;
  referenceType: WalletReferenceType;
  referenceId?: string;
  note: string;
}): Promise<void> {
  const walletRef = doc(db, 'wallets', params.targetUid);
  const txnId = makeSafeId('wtx');
  try {
    const walletSnap = await getDoc(walletRef);
    if (!walletSnap.exists()) {
      throw new Error('User must activate their RojgarBazar Wallet before receiving wallet credits.');
    }
    const wallet = walletSnap.data() as WalletProfile;
    const nextSnapshot = computeWalletCredit(wallet, params.amountInr);

    await updateDoc(walletRef, {
      ...nextSnapshot,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'walletTransactions', txnId), {
      walletUid: params.targetUid,
      type: params.type,
      direction: 'credit',
      amountInr: roundInr(params.amountInr),
      status: 'completed',
      referenceType: params.referenceType,
      ...(params.referenceId ? { referenceId: params.referenceId.slice(0, 128) } : {}),
      note: params.note.trim().slice(0, 240),
      idempotencyKey: `admin_cr_${params.referenceType}_${params.referenceId || txnId}`.slice(0, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent({
      actorUid: params.adminUid,
      actorRole: 'admin',
      action: 'WALLET_DIRECT_CREDIT',
      targetType: 'wallet',
      targetId: params.targetUid,
      summary: `Credited ₹${roundInr(params.amountInr)} (${params.type}) to ${params.targetUid}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wallets/${params.targetUid}`);
  }
}

export { addDoc };

