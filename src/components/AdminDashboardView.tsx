import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiGet } from '../lib/apiClient';
import {
  adminCreateOrUpdateReferralBonus,
  adminExpireSellerMembership,
  adminFetchAllData,
  adminMarkCommissionPaid,
  adminRefundOrderAndReverseCommission,
  adminSavePlatformConfig,
  adminToggleOrderFraud,
  adminUpdateUserStatus,
  adminVerifyAndActivateMembership,
  adminVerifyOrderAndRecordCommission,
  removeProduct,
} from '../lib/firestoreService';
import { DEFAULT_PLATFORM_CONFIG, formatInr, toMillis } from '../shared/businessRules';
import type {
  AgentProfile,
  AuditLogEntry,
  CommissionRecord,
  MembershipRecord,
  Order,
  PaymentRecord,
  PlatformConfig,
  Product,
  ReferralRecord,
  SellerProfile,
  UserProfile,
  WalletProfile,
  WalletTransaction,
} from '../shared/types';
import { PaymentGatewayNotice } from './PaymentGatewayNotice';
import { PaymentGatewaySystemPanel } from './PaymentGatewaySystemPanel';
import { AdminWalletPanel } from './AdminWalletPanel';

type AdminTab =
  | 'overview'
  | 'sellers'
  | 'orders'
  | 'payments'
  | 'wallets'
  | 'commissions'
  | 'users_products'
  | 'rules'
  | 'audit';

export function AdminDashboardView({ onRequireSignIn }: { onRequireSignIn: () => void }) {
  const { authReady, firebaseUser, isAdmin, gatewayStatus, refreshProfiles } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [integrationInfo, setIntegrationInfo] = useState<Record<string, unknown> | null>(null);

  const [data, setData] = useState<{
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
  }>({
    users: [],
    sellers: [],
    agents: [],
    products: [],
    orders: [],
    payments: [],
    memberships: [],
    commissions: [],
    referrals: [],
    auditLogs: [],
    wallets: [],
    walletTransactions: [],
    config: null,
  });

  const [ruleForm, setRuleForm] = useState(DEFAULT_PLATFORM_CONFIG);

  const loadAll = useCallback(async () => {
    if (!firebaseUser || !isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [all, sysInfo] = await Promise.all([
        adminFetchAllData(),
        apiGet<Record<string, unknown>>('/api/system/integrations', true).catch(() => null),
      ]);
      setData(all);
      setIntegrationInfo(sysInfo);
      if (all.config) {
        setRuleForm({
          totalCommissionPct: all.config.totalCommissionPct,
          agentCommissionPct: all.config.agentCommissionPct,
          platformCommissionPct: all.config.platformCommissionPct,
          sellerMembershipFeeInr: all.config.sellerMembershipFeeInr,
          sellerMembershipMonths: all.config.sellerMembershipMonths,
          referralBonusTotalInr: all.config.referralBonusTotalInr,
          referrerShareInr: all.config.referrerShareInr,
          newAgentShareInr: all.config.newAgentShareInr,
          referralMinOrderInr: all.config.referralMinOrderInr,
          referralPayoutDelayDays: all.config.referralPayoutDelayDays,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, isAdmin]);

  useEffect(() => {
    if (authReady && firebaseUser && isAdmin) {
      void loadAll();
    }
  }, [authReady, firebaseUser, isAdmin, loadAll]);

  const metrics = useMemo(() => {
    const verifiedOrders = data.orders.filter(
      (o) => o.paymentStatus === 'verified' && o.orderStatus !== 'refunded' && !o.fraudFlagged,
    );
    const grossGmv = verifiedOrders.reduce((s, o) => s + o.totalAmountInr, 0);
    const activeCommissions = data.commissions.filter((c) => c.status !== 'reversed');
    const platformEarned = activeCommissions.reduce((s, c) => s + c.platformCommissionInr, 0);
    const agentEarned = activeCommissions.reduce((s, c) => s + c.agentCommissionInr, 0);
    const reversedCount = data.commissions.filter((c) => c.status === 'reversed').length;
    const activeSellers = data.sellers.filter((s) => s.membershipStatus === 'active').length;
    const pendingMemberships = data.memberships.filter((m) => m.status === 'pending_payment').length;
    return {
      grossGmv,
      platformEarned,
      agentEarned,
      reversedCount,
      activeSellers,
      pendingMemberships,
    };
  }, [data]);

  if (!firebaseUser) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-4">
        <h1 className="text-2xl font-semibold text-stone-900">Admin Console</h1>
        <p className="text-sm text-stone-600">
          Sign in with an authorized administrator account to access operations and compliance.
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-10 text-center space-y-2">
        <h1 className="text-xl font-semibold text-stone-900">Access Denied</h1>
        <p className="text-sm text-stone-600">
          Account {firebaseUser.email} does not hold administrator privileges.
        </p>
      </div>
    );
  }

  const handleDownloadCsv = () => {
    const header = [
      'Order ID',
      'Seller ID',
      'Agent Code',
      'Amount INR',
      'Payment Status',
      'Order Status',
      'Fraud Flagged',
    ].join(',');
    const rows = data.orders.map((o) =>
      [
        o.id,
        o.sellerId,
        o.agentReferralCode || '',
        o.totalAmountInr,
        o.paymentStatus,
        o.orderStatus,
        o.fraudFlagged,
      ].join(','),
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rojgarbazar-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await adminSavePlatformConfig(firebaseUser.uid, {
        ...ruleForm,
        totalCommissionPct: Number(ruleForm.agentCommissionPct) + Number(ruleForm.platformCommissionPct),
        referralBonusTotalInr: Number(ruleForm.referrerShareInr) + Number(ruleForm.newAgentShareInr),
      });
      await Promise.all([loadAll(), refreshProfiles()]);
      setNotice('Commission and referral rules saved to Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save rules.');
    }
  };

  const resolveAgentByCode = (code?: string): AgentProfile | undefined => {
    if (!code) return undefined;
    const upper = code.trim().toUpperCase();
    return data.agents.find((a) => a.referralCode === upper);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-stone-500">
            Admin Console · {firebaseUser.email}
          </div>
          <h1 className="mt-1 text-2xl font-bold text-stone-900">
            Marketplace Operations & Financial Control
          </h1>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="px-3.5 py-2 border border-stone-200 bg-white text-xs font-medium rounded-lg hover:border-stone-300 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="px-3.5 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Ledger
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-stone-200 pb-3 overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'Reports & Overview' },
            { id: 'payments', label: `Payments & Gateways (${data.payments.length})` },
            { id: 'wallets', label: `Wallets & UPI (${data.wallets.length})` },
            { id: 'sellers', label: `Sellers & Memberships (${data.sellers.length})` },
            { id: 'orders', label: `Orders & Refunds (${data.orders.length})` },
            { id: 'commissions', label: `Agents & Commissions (${data.commissions.length})` },
            { id: 'users_products', label: `Users & Catalog (${data.users.length})` },
            { id: 'rules', label: 'Rules & Integrations' },
            { id: 'audit', label: `Audit Logs (${data.auditLogs.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 smooth-transition ${
              tab === t.id
                ? 'bg-[#0F4C5C] text-white'
                : 'bg-white border border-stone-200 text-stone-700 hover:border-stone-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && <div className="text-sm text-stone-500">Syncing Firestore collections...</div>}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-3 border border-stone-200 bg-white rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
            <div className="p-5">
              <div className="text-xs text-stone-500">Verified Gross Sales (GMV)</div>
              <div className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
                {formatInr(metrics.grossGmv)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Platform Commission (3%)</div>
              <div className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
                {formatInr(metrics.platformEarned)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Agent Commissions (2%)</div>
              <div className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
                {formatInr(metrics.agentEarned)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 border border-stone-200 bg-white rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
            <div className="p-5">
              <div className="text-xs text-stone-500">Active Sellers</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{metrics.activeSellers}</div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Pending Memberships</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">
                {metrics.pendingMemberships}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Registered Agents</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{data.agents.length}</div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Reversed Commissions</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{metrics.reversedCount}</div>
            </div>
          </div>

          <PaymentGatewayNotice gatewayStatus={gatewayStatus} contextLabel="Admin Overview" />
        </div>
      )}

      {tab === 'payments' && (
        <PaymentGatewaySystemPanel
          adminUid={firebaseUser.uid}
          gatewayStatus={gatewayStatus}
          payments={data.payments}
          onRefreshAll={loadAll}
        />
      )}

      {tab === 'wallets' && (
        <AdminWalletPanel
          adminUid={firebaseUser.uid}
          users={data.users}
          wallets={data.wallets}
          walletTransactions={data.walletTransactions}
          onRefreshAll={loadAll}
        />
      )}

      {tab === 'sellers' && (
        <div className="space-y-6">
          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">
                Pending & Active Seller Memberships (₹500 / 12 mo)
              </h2>
            </div>
            {data.memberships.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">
                No membership records yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-3 px-4">Membership ID</th>
                      <th className="py-3 px-4">Seller UID</th>
                      <th className="py-3 px-4 text-right">Fee</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.memberships.map((m) => {
                      const seller = data.sellers.find((s) => s.uid === m.sellerId);
                      return (
                        <tr key={m.id}>
                          <td className="py-3 px-4 font-mono text-xs">{m.id}</td>
                          <td className="py-3 px-4 text-xs">
                            <div>{seller?.businessName || m.sellerId}</div>
                            <div className="font-mono text-stone-400">{m.sellerId}</div>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {formatInr(m.amountInr)}
                          </td>
                          <td className="py-3 px-4 capitalize text-xs">
                            {m.status.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {m.status === 'pending_payment' && (
                              <button
                                type="button"
                                onClick={() =>
                                  adminVerifyAndActivateMembership({
                                    adminUid: firebaseUser.uid,
                                    sellerId: m.sellerId,
                                    membershipId: m.id,
                                    paymentId: m.paymentId,
                                    currentExpiresAt: seller?.membershipExpiresAt,
                                  })
                                    .then(() => {
                                      setNotice(`Activated 12-month membership for ${m.sellerId}.`);
                                      return loadAll();
                                    })
                                    .catch((e) => setError(String(e)))
                                }
                                className="px-3 py-1 bg-[#0F4C5C] text-white text-xs rounded-md"
                              >
                                Verify & Activate 12 Mo
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">Registered Sellers</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-3 px-4">Business</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-4">Membership</th>
                    <th className="py-3 px-4">Expires</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.sellers.map((s) => {
                    const exp = toMillis(s.membershipExpiresAt);
                    return (
                      <tr key={s.uid}>
                        <td className="py-3 px-4 font-medium">{s.businessName}</td>
                        <td className="py-3 px-4 text-xs text-stone-600">
                          {s.city}, {s.state}
                        </td>
                        <td className="py-3 px-4 capitalize text-xs">
                          {s.membershipStatus.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums">
                          {exp ? new Date(exp).toLocaleDateString('en-IN') : '—'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {s.membershipStatus === 'active' && (
                            <button
                              type="button"
                              onClick={() =>
                                adminExpireSellerMembership(firebaseUser.uid, s.uid).then(loadAll)
                              }
                              className="px-2.5 py-1 border border-stone-300 text-xs rounded-md hover:bg-stone-50"
                            >
                              Mark Expired
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-6">
          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">
                Orders, Verification & Refunds
              </h2>
            </div>
            {data.orders.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">No orders placed yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-3 px-4">Order ID</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4">Agent Code</th>
                      <th className="py-3 px-4">Payment</th>
                      <th className="py-3 px-4">Order State</th>
                      <th className="py-3 px-4">Fraud</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.orders.map((ord) => {
                      const matchedAgent = resolveAgentByCode(ord.agentReferralCode);
                      return (
                        <tr key={ord.id}>
                          <td className="py-3 px-4 font-mono text-xs">{ord.id}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-medium">
                            {formatInr(ord.totalAmountInr)}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs">
                            {ord.agentReferralCode || '—'}
                          </td>
                          <td className="py-3 px-4 capitalize text-xs">{ord.paymentStatus}</td>
                          <td className="py-3 px-4 capitalize text-xs">
                            {ord.orderStatus.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {ord.fraudFlagged ? 'Flagged' : 'Clean'}
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            {ord.paymentStatus === 'pending' && !ord.fraudFlagged && (
                              <button
                                type="button"
                                onClick={() =>
                                  adminVerifyOrderAndRecordCommission({
                                    adminUid: firebaseUser.uid,
                                    order: ord,
                                    agentId: matchedAgent?.uid,
                                    config: ruleForm,
                                  })
                                    .then(() => {
                                      setNotice(`Verified order ${ord.id} and posted commission.`);
                                      return loadAll();
                                    })
                                    .catch((e) => setError(String(e)))
                                }
                                className="px-2.5 py-1 bg-[#0F4C5C] text-white text-xs rounded-md"
                              >
                                Verify & Post Commission
                              </button>
                            )}
                            {ord.orderStatus !== 'refunded' && (
                              <button
                                type="button"
                                onClick={() =>
                                  adminRefundOrderAndReverseCommission({
                                    adminUid: firebaseUser.uid,
                                    order: ord,
                                    reason: 'Admin processed refund',
                                  }).then(loadAll)
                                }
                                className="px-2.5 py-1 border border-red-200 text-red-700 text-xs rounded-md"
                              >
                                Refund & Reverse
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                adminToggleOrderFraud(
                                  firebaseUser.uid,
                                  ord.id,
                                  !ord.fraudFlagged,
                                ).then(loadAll)
                              }
                              className="px-2.5 py-1 border border-stone-200 text-xs rounded-md"
                            >
                              {ord.fraudFlagged ? 'Clear Fraud' : 'Flag Fraud'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'commissions' && (
        <div className="space-y-6">
          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">
                Commission Ledger (5% Total · 2% Agent · 3% Platform)
              </h2>
            </div>
            {data.commissions.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">
                No commissions recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-3 px-4">Order</th>
                      <th className="py-3 px-4 text-right">Order INR</th>
                      <th className="py-3 px-4 text-right">Agent (2%)</th>
                      <th className="py-3 px-4 text-right">Platform (3%)</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {data.commissions.map((c) => (
                      <tr key={c.id}>
                        <td className="py-3 px-4 font-mono text-xs">{c.orderId}</td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatInr(c.orderAmountInr)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatInr(c.agentCommissionInr)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatInr(c.platformCommissionInr)}
                        </td>
                        <td className="py-3 px-4 capitalize text-xs">
                          {c.status.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {c.status === 'eligible' && (
                            <button
                              type="button"
                              onClick={() =>
                                adminMarkCommissionPaid(firebaseUser.uid, c.id).then(loadAll)
                              }
                              className="px-2.5 py-1 bg-emerald-700 text-white text-xs rounded-md"
                            >
                              Mark Paid
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">
                Agents & ₹500 Split Referral Bonus Queue
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-3 px-4">Agent</th>
                    <th className="py-3 px-4">Referral Code</th>
                    <th className="py-3 px-4">Referred By</th>
                    <th className="py-3 px-4 text-right">Bonus Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.agents.map((ag) => {
                    const referrer = resolveAgentByCode(ag.referredByAgentCode);
                    const existingRef = data.referrals.find((r) => r.newAgentId === ag.uid);
                    return (
                      <tr key={ag.uid}>
                        <td className="py-3 px-4 font-medium">{ag.fullName}</td>
                        <td className="py-3 px-4 font-mono text-xs">{ag.referralCode}</td>
                        <td className="py-3 px-4 font-mono text-xs">
                          {ag.referredByAgentCode || 'Direct'}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          {referrer && !existingRef && (
                            <button
                              type="button"
                              onClick={() =>
                                adminCreateOrUpdateReferralBonus({
                                  adminUid: firebaseUser.uid,
                                  referrerAgentId: referrer.uid,
                                  newAgentId: ag.uid,
                                  referralCode: referrer.referralCode,
                                  config: ruleForm,
                                  status: 'eligible',
                                }).then(loadAll)
                              }
                              className="px-2.5 py-1 bg-[#0F4C5C] text-white text-xs rounded-md"
                            >
                              Approve ₹250 + ₹250 Split
                            </button>
                          )}
                          {existingRef && (
                            <span className="text-xs capitalize text-stone-600">
                              Bonus: {existingRef.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'users_products' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">User Accounts</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-2.5 px-4">User</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.users.map((u) => (
                    <tr key={u.uid}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{u.displayName}</div>
                        <div className="text-xs text-stone-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-4 capitalize text-xs">{u.role}</td>
                      <td className="py-2.5 px-4 capitalize text-xs">{u.status}</td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            adminUpdateUserStatus(
                              firebaseUser.uid,
                              u.uid,
                              u.status === 'active' ? 'suspended' : 'active',
                            ).then(loadAll)
                          }
                          className="px-2.5 py-1 border border-stone-200 text-xs rounded-md"
                        >
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200">
              <h2 className="text-base font-semibold text-stone-900">Catalog Moderation</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-4 text-right">Price</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.products.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{p.title}</div>
                        <div className="text-xs text-stone-500">{p.sellerName}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {formatInr(p.priceInr)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            removeProduct(p.id, firebaseUser.uid, 'admin').then(loadAll)
                          }
                          className="px-2.5 py-1 border border-red-200 text-red-700 text-xs rounded-md"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveRules}
            className="lg:col-span-7 bg-white border border-stone-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-stone-900">
              Configurable Commission & Referral Rules
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Agent Commission (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={ruleForm.agentCommissionPct}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, agentCommissionPct: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Platform Fee (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={ruleForm.platformCommissionPct}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, platformCommissionPct: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Referring Agent Bonus (₹)
                </label>
                <input
                  type="number"
                  value={ruleForm.referrerShareInr}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, referrerShareInr: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  New Agent Bonus (₹)
                </label>
                <input
                  type="number"
                  value={ruleForm.newAgentShareInr}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, newAgentShareInr: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Min Verified Sales for Referral (₹)
                </label>
                <input
                  type="number"
                  value={ruleForm.referralMinOrderInr}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, referralMinOrderInr: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Referral Payout Delay (Days)
                </label>
                <input
                  type="number"
                  value={ruleForm.referralPayoutDelayDays}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, referralPayoutDelayDays: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
            >
              Save Platform Rules
            </button>
          </form>

          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-stone-900">Owner Integration Status</h2>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between py-2 border-b border-stone-100">
                <span className="text-stone-600">Firebase Auth & Rules</span>
                <span className="font-medium text-emerald-700">Connected & Deployed</span>
              </div>
              <div className="flex justify-between py-2 border-b border-stone-100">
                <span className="text-stone-600">Server ID Token Verification</span>
                <span className="font-medium text-emerald-700">Active</span>
              </div>
              <div className="flex justify-between py-2 border-b border-stone-100">
                <span className="text-stone-600">Cashfree Keys &amp; Webhook</span>
                <span
                  className={`font-medium ${
                    gatewayStatus?.configured ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {gatewayStatus?.configured ? `Configured (${gatewayStatus.mode})` : 'Requires Setup'}
                </span>
              </div>
              {integrationInfo?.serverSideWebhookFirestoreWriteNote ? (
                <p className="text-xs text-stone-600 leading-relaxed pt-2">
                  {String(integrationInfo.serverSideWebhookFirestoreWriteNote)}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-stone-200">
            <h2 className="text-base font-semibold text-stone-900">Immutable Security Audit Logs</h2>
          </div>
          {data.auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">No audit entries yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Actor Role</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {data.auditLogs.map((log) => {
                    const ts = toMillis(log.createdAt);
                    return (
                      <tr key={log.id}>
                        <td className="py-3 px-4 font-mono text-xs text-stone-500 tabular-nums whitespace-nowrap">
                          {ts ? new Date(ts).toLocaleString('en-IN') : '—'}
                        </td>
                        <td className="py-3 px-4 capitalize text-xs">{log.actorRole}</td>
                        <td className="py-3 px-4 font-mono text-xs">{log.action}</td>
                        <td className="py-3 px-4 text-xs text-stone-700">{log.summary}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
