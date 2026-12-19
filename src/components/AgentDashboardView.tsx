import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  listAgentCommissions,
  listAgentOrders,
  listAgentReferrals,
} from '../lib/firestoreService';
import { formatInr, toMillis } from '../shared/businessRules';
import type { CommissionRecord, Order, ReferralRecord } from '../shared/types';

export function AgentDashboardView({
  onRequireSignIn,
}: {
  onRequireSignIn: (role: 'agent') => void;
}) {
  const { authReady, firebaseUser, userProfile, agentProfile, platformConfig } = useAuth();
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAgentData = useCallback(async () => {
    if (!firebaseUser || userProfile?.role !== 'agent') return;
    setLoading(true);
    setError(null);
    try {
      const [comms, refs, ords] = await Promise.all([
        listAgentCommissions(firebaseUser.uid),
        listAgentReferrals(firebaseUser.uid),
        listAgentOrders(firebaseUser.uid),
      ]);
      setCommissions(comms);
      setReferrals(refs);
      setOrders(ords);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load agent ledger.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, userProfile?.role]);

  useEffect(() => {
    if (authReady && firebaseUser && userProfile?.role === 'agent') {
      void loadAgentData();
    }
  }, [authReady, firebaseUser, userProfile?.role, loadAgentData]);

  const metrics = useMemo(() => {
    const eligibleOrPaid = commissions.filter(
      (c) => c.status === 'eligible' || c.status === 'paid',
    );
    const salesVolume = eligibleOrPaid.reduce((s, c) => s + c.orderAmountInr, 0);
    const earnedComm = eligibleOrPaid.reduce((s, c) => s + c.agentCommissionInr, 0);
    const referralEarned = referrals
      .filter((r) => r.status === 'eligible' || r.status === 'paid')
      .reduce((s, r) => {
        const share =
          r.referrerAgentId === firebaseUser?.uid ? r.referrerShareInr : r.newAgentShareInr;
        return s + share;
      }, 0);
    return { salesVolume, earnedComm, referralEarned };
  }, [commissions, referrals, firebaseUser?.uid]);

  if (!firebaseUser || !userProfile) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-4">
        <h1 className="text-2xl font-semibold text-stone-900">RojgarBazar Agent Network</h1>
        <p className="text-sm text-stone-600 max-w-lg mx-auto">
          Free registration for field sales agents. Receive a unique referral ID, earn{' '}
          {platformConfig.agentCommissionPct}% commission on verified eligible orders, and split a{' '}
          {formatInr(platformConfig.referralBonusTotalInr)} referral bonus (
          {formatInr(platformConfig.referrerShareInr)} +{' '}
          {formatInr(platformConfig.newAgentShareInr)}) when recruiting new agents.
        </p>
        <button
          type="button"
          onClick={() => onRequireSignIn('agent')}
          className="px-5 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
        >
          Register Free as Agent
        </button>
      </div>
    );
  }

  if (userProfile.role !== 'agent' || !agentProfile) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-3">
        <h2 className="text-xl font-semibold text-stone-900">Agent Role Required</h2>
        <p className="text-sm text-stone-600">
          Your signed-in account ({userProfile.email}) is registered as{' '}
          <span className="font-medium capitalize">{userProfile.role}</span>.
        </p>
      </div>
    );
  }

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(agentProfile.referralCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      {/* Header & Referral Code */}
      <div className="bg-white border border-stone-200 rounded-xl p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="text-xs text-stone-500">
            Field Agent Dashboard · Status: <span className="capitalize">{agentProfile.status}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-stone-900">{agentProfile.fullName}</h1>
          <p className="mt-1 text-sm text-stone-600">
            Share your referral ID with customers at checkout ({platformConfig.agentCommissionPct}%
            commission) or with new agents ({formatInr(platformConfig.referrerShareInr)} /{' '}
            {formatInr(platformConfig.newAgentShareInr)} split bonus).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="px-4 py-2 bg-stone-50 border border-stone-200 rounded-lg font-mono text-sm font-semibold text-stone-900">
            {agentProfile.referralCode}
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="px-3.5 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] inline-flex items-center gap-1.5 smooth-transition"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Referral ID'}
          </button>
          <button
            type="button"
            onClick={loadAgentData}
            className="px-3.5 py-2 border border-stone-200 bg-white text-xs font-medium rounded-lg hover:border-stone-300 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-stone-200 bg-white rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs text-stone-500">Eligible Sales Facilitated</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
            {formatInr(metrics.salesVolume)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">
            Order Commissions ({platformConfig.agentCommissionPct}%)
          </div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
            {formatInr(metrics.earnedComm)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Referral Bonus Share</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
            {formatInr(metrics.referralEarned)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Attributed Orders</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">{orders.length}</div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Commission History Table */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-stone-200">
          <h2 className="text-lg font-semibold text-stone-900">Commission Ledger</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Commissions apply exclusively to server-verified orders and reverse automatically on
            cancellation, refund, or fraud flags.
          </p>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-stone-500">Loading commission ledger...</div>
        ) : commissions.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-500">
            No commission entries recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-3 px-4 font-medium">Order ID</th>
                  <th className="py-3 px-4 font-medium text-right">Order Value</th>
                  <th className="py-3 px-4 font-medium text-right">Your Share (2%)</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Notes</th>
                  <th className="py-3 px-4 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {commissions.map((c) => {
                  const ts = toMillis(c.createdAt);
                  return (
                    <tr key={c.id} className="hover:bg-stone-50/60">
                      <td className="py-3 px-4 font-mono text-xs">{c.orderId}</td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatInr(c.orderAmountInr)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {c.status === 'reversed' ? '₹0' : formatInr(c.agentCommissionInr)}
                      </td>
                      <td className="py-3 px-4 capitalize text-xs">
                        {c.status.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-500">
                        {c.reversalReason || 'Verified order commission'}
                      </td>
                      <td className="py-3 px-4 text-right text-xs text-stone-500 tabular-nums">
                        {ts ? new Date(ts).toLocaleDateString('en-IN') : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Referral Bonus Ledger */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-stone-200">
          <h2 className="text-lg font-semibold text-stone-900">Agent Referral Bonus Tracker</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            {formatInr(platformConfig.referralBonusTotalInr)} total split:{' '}
            {formatInr(platformConfig.referrerShareInr)} referring agent +{' '}
            {formatInr(platformConfig.newAgentShareInr)} new agent after{' '}
            {formatInr(platformConfig.referralMinOrderInr)} verified sales and{' '}
            {platformConfig.referralPayoutDelayDays}-day holding window.
          </p>
        </div>
        {referrals.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-500">
            No referral bonus entries yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-3 px-4 font-medium">Referral ID</th>
                  <th className="py-3 px-4 font-medium">Role in Referral</th>
                  <th className="py-3 px-4 font-medium text-right">Your Share</th>
                  <th className="py-3 px-4 font-medium">Min Order Rule</th>
                  <th className="py-3 px-4 font-medium">Holding Window</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {referrals.map((r) => {
                  const isReferrer = r.referrerAgentId === firebaseUser.uid;
                  const share = isReferrer ? r.referrerShareInr : r.newAgentShareInr;
                  return (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-mono text-xs">{r.id}</td>
                      <td className="py-3 px-4 text-xs">
                        {isReferrer ? 'Referring Agent' : 'Referred New Agent'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {formatInr(share)}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs">
                        {formatInr(r.minEligibleOrderInr)}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs">{r.payoutDelayDays} days</td>
                      <td className="py-3 px-4 capitalize text-xs">
                        {r.status.replace('_', ' ')}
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
  );
}
