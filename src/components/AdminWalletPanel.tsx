import React, { useEffect, useState } from 'react';
import { ShieldCheck, Wallet } from 'lucide-react';
import { apiGet } from '../lib/apiClient';
import {
  activateAdminTreasuryWallet,
  adminCreditWalletDirect,
  adminProcessWalletTransaction,
  adminSetWalletStatusAndUpiVerified,
} from '../lib/firestoreService';
import { formatInr, toMillis } from '../shared/businessRules';
import type {
  UpiConfigStatus,
  UserProfile,
  WalletProfile,
  WalletTransaction,
} from '../shared/types';

export function AdminWalletPanel({
  adminUid,
  users,
  wallets,
  walletTransactions,
  onRefreshAll,
}: {
  adminUid: string;
  users: UserProfile[];
  wallets: WalletProfile[];
  walletTransactions: WalletTransaction[];
  onRefreshAll: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [targetUid, setTargetUid] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [creditType, setCreditType] = useState<
    'credit_commission' | 'credit_referral' | 'credit_refund' | 'credit_topup'
  >('credit_commission');
  const [creditNote, setCreditNote] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | WalletTransaction['status']>('all');
  const [upiConfig, setUpiConfig] = useState<UpiConfigStatus | null>(null);
  const [adminHolderName, setAdminHolderName] = useState('Shyamveer');
  const [adminUpiId, setAdminUpiId] = useState('yadavshyamveer2738@ibl');

  const adminWallet = wallets.find((w) => w.uid === adminUid) || null;

  useEffect(() => {
    apiGet<UpiConfigStatus>('/api/upi/config', false)
      .then((cfg) => {
        setUpiConfig(cfg);
        if (cfg?.merchantUpiVpa && !adminWallet?.upiId) {
          setAdminUpiId(cfg.merchantUpiVpa);
        }
      })
      .catch(() => null);
  }, [adminWallet?.upiId]);

  useEffect(() => {
    if (adminWallet?.upiHolderName) setAdminHolderName(adminWallet.upiHolderName);
    if (adminWallet?.upiId) setAdminUpiId(adminWallet.upiId);
  }, [adminWallet?.upiHolderName, adminWallet?.upiId]);

  const handleActivateAdminWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('admin_activate');
    setFeedback(null);
    try {
      const updated = await activateAdminTreasuryWallet({
        adminUid,
        upiHolderName: adminHolderName,
        upiId: adminUpiId,
      });
      setFeedback({
        type: 'ok',
        text: `Admin wallet activated & verified for ${updated.upiHolderName || adminHolderName} (${updated.upiId || adminUpiId}). Current balance: ${formatInr(updated.balanceInr)}.`,
      });
      await onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to activate Admin wallet.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const userName = (uid: string) => {
    const u = users.find((x) => x.uid === uid);
    return u ? `${u.displayName} (${u.role})` : uid;
  };

  const handleToggleFreeze = async (w: WalletProfile) => {
    setBusyId(`status:${w.uid}`);
    setFeedback(null);
    try {
      const next = w.status === 'frozen' ? 'active' : 'frozen';
      await adminSetWalletStatusAndUpiVerified({ adminUid, targetUid: w.uid, status: next });
      setFeedback({ type: 'ok', text: `Wallet ${w.uid} status set to ${next}.` });
      await onRefreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyUpi = async (w: WalletProfile) => {
    setBusyId(`upi:${w.uid}`);
    setFeedback(null);
    try {
      const next = !w.upiVerified;
      await adminSetWalletStatusAndUpiVerified({
        adminUid,
        targetUid: w.uid,
        upiVerified: next,
      });
      setFeedback({
        type: 'ok',
        text: `UPI handle ${w.upiId || ''} marked ${next ? 'verified' : 'unverified'}.`,
      });
      await onRefreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDecision = async (txn: WalletTransaction, decision: 'approve' | 'reject') => {
    setBusyId(txn.id);
    setFeedback(null);
    try {
      await adminProcessWalletTransaction({ adminUid, txn, decision });
      setFeedback({
        type: 'ok',
        text: `Transaction ${txn.id} (${formatInr(txn.amountInr)}) ${decision === 'approve' ? 'approved & settled' : 'rejected'}.`,
      });
      await onRefreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDirectCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUid) return;
    setBusyId('direct_credit');
    setFeedback(null);
    try {
      await adminCreditWalletDirect({
        adminUid,
        targetUid,
        amountInr: Number(creditAmount),
        type: creditType,
        referenceType:
          creditType === 'credit_commission'
            ? 'commission'
            : creditType === 'credit_referral'
              ? 'referral'
              : creditType === 'credit_refund'
                ? 'order'
                : 'adjustment',
        note: creditNote.trim() || `Admin ${creditType.replace('_', ' ')}`,
      });
      setCreditAmount('');
      setCreditNote('');
      setFeedback({ type: 'ok', text: `Credited wallet for ${targetUid}.` });
      await onRefreshAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Credit failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const filteredTxns = walletTransactions.filter(
    (t) => filterStatus === 'all' || t.status === filterStatus,
  );

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Admin Treasury Wallet Activation Card */}
      <form
        onSubmit={handleActivateAdminWallet}
        className="bg-white border border-stone-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Wallet className="w-5 h-5 text-[#0F4C5C] shrink-0 mt-0.5" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-stone-900">
                  Admin Treasury Wallet ({adminWallet?.upiHolderName || 'Shyamveer'})
                </h2>
                <span
                  className={`text-xs font-medium ${
                    adminWallet?.status === 'active' && adminWallet?.upiVerified
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {adminWallet?.status === 'active'
                    ? adminWallet.upiVerified
                      ? 'Active & UPI Verified'
                      : 'Active (Verify UPI)'
                    : 'Not Activated'}
                </span>
              </div>
              <p className="text-xs text-stone-500 mt-0.5">
                Links your real receiving UPI account
                {upiConfig?.bankLabel ? ` (${upiConfig.bankLabel})` : ''} to the Admin Firestore
                wallet ledger. Starts at ₹0 with zero simulated credits.
              </p>
            </div>
          </div>
          {adminWallet && (
            <div className="text-left sm:text-right shrink-0">
              <div className="text-[11px] text-stone-500">Wallet Balance</div>
              <div className="text-lg font-bold text-stone-900 tabular-nums">
                {formatInr(adminWallet.balanceInr)}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Wallet Holder Name
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={adminHolderName}
              onChange={(e) => setAdminHolderName(e.target.value)}
              placeholder="Shyamveer"
              className="w-full px-3 py-2 text-xs border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Linked Receiving UPI ID (Public VPA)
            </label>
            <input
              type="text"
              required
              value={adminUpiId}
              onChange={(e) => setAdminUpiId(e.target.value)}
              placeholder="yadavshyamveer2738@ibl"
              className="w-full px-3 py-2 text-xs font-mono border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0F4C5C] shrink-0" />
            No UPI PIN, MPIN, or bank password is ever stored.
          </div>
          <button
            type="submit"
            disabled={busyId === 'admin_activate'}
            className="px-4 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
          >
            {busyId === 'admin_activate'
              ? 'Activating...'
              : adminWallet?.status === 'active'
                ? 'Save & Verify Admin Wallet'
                : 'Activate Admin Wallet Now'}
          </button>
        </div>
      </form>

      {/* Active Wallets */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-stone-200">
          <h2 className="text-base font-semibold text-stone-900">
            Activated User Wallets & Linked UPI Handles
          </h2>
        </div>
        {wallets.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No user wallets have been activated yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Linked UPI ID</th>
                  <th className="py-3 px-4 text-right">Balance</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {wallets.map((w) => (
                  <tr key={w.uid}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-stone-900 text-xs">{userName(w.uid)}</div>
                      <div className="font-mono text-[11px] text-stone-400">{w.uid}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="font-mono text-stone-800">{w.upiId || 'Not linked'}</div>
                      {w.upiId && (
                        <div className="text-[11px] text-stone-500">
                          {w.upiHolderName || '—'} ·{' '}
                          <span className={w.upiVerified ? 'text-emerald-700' : 'text-amber-700'}>
                            {w.upiVerified ? 'Verified' : 'Unverified'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold">
                      {formatInr(w.balanceInr)}
                    </td>
                    <td className="py-3 px-4 capitalize text-xs">{w.status}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {w.upiId && (
                        <button
                          type="button"
                          disabled={busyId === `upi:${w.uid}`}
                          onClick={() => handleVerifyUpi(w)}
                          className="px-2.5 py-1 border border-stone-200 text-xs rounded-md hover:border-stone-300"
                        >
                          {w.upiVerified ? 'Revoke UPI' : 'Verify UPI'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `status:${w.uid}`}
                        onClick={() => handleToggleFreeze(w)}
                        className="px-2.5 py-1 border border-stone-200 text-xs rounded-md hover:border-stone-300"
                      >
                        {w.status === 'frozen' ? 'Unfreeze' : 'Freeze'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pending / Historical Wallet Transactions */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              UPI Top-Up & Withdrawal Queue
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Approve only after confirming the UTR or Cashfree settlement.
            </p>
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | WalletTransaction['status'])}
            className="px-2.5 py-1.5 text-xs border border-stone-200 rounded-lg bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="completed">Completed</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        {filteredTxns.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No wallet transactions match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-3 px-4">Account / Type</th>
                  <th className="py-3 px-4">UTR / Payment / UPI</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredTxns.map((txn) => {
                  const ts = toMillis(txn.createdAt);
                  return (
                    <tr key={txn.id}>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-stone-900">
                          {userName(txn.walletUid)}
                        </div>
                        <div className="text-[11px] text-stone-500 capitalize">
                          {txn.type.replace(/_/g, ' ')} ·{' '}
                          {ts ? new Date(ts).toLocaleDateString('en-IN') : '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-stone-600">
                        <div>{txn.utrReference || txn.paymentId || txn.referenceId || '—'}</div>
                        {txn.upiId && <div className="text-[11px] text-stone-400">{txn.upiId}</div>}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {txn.direction === 'credit' ? '+' : '-'}
                        {formatInr(txn.amountInr)}
                      </td>
                      <td className="py-3 px-4 capitalize text-xs">
                        {txn.status.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {txn.status === 'pending_verification' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === txn.id}
                              onClick={() => handleDecision(txn, 'approve')}
                              className="px-2.5 py-1 bg-[#0F4C5C] text-white text-xs rounded-md disabled:opacity-50"
                            >
                              {txn.direction === 'credit' ? 'Approve Credit' : 'Mark Paid'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === txn.id}
                              onClick={() => handleDecision(txn, 'reject')}
                              className="px-2.5 py-1 border border-red-200 text-red-700 text-xs rounded-md disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </>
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

      {/* Direct Commission / Referral / Refund Credit Tool */}
      <form
        onSubmit={handleDirectCredit}
        className="bg-white border border-stone-200 rounded-xl p-6 space-y-4 max-w-2xl"
      >
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            Post Verified Commission / Referral / Refund Credit
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Credits an activated user wallet directly with an immutable ledger entry.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            required
            value={targetUid}
            onChange={(e) => setTargetUid(e.target.value)}
            className="px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white"
          >
            <option value="">Select Wallet Account</option>
            {wallets.map((w) => (
              <option key={w.uid} value={w.uid}>
                {userName(w.uid)}
              </option>
            ))}
          </select>
          <select
            value={creditType}
            onChange={(e) => setCreditType(e.target.value as typeof creditType)}
            className="px-3 py-2 text-xs border border-stone-200 rounded-lg bg-white"
          >
            <option value="credit_commission">Agent Commission (2%)</option>
            <option value="credit_referral">Referral Bonus (₹250)</option>
            <option value="credit_refund">Order Refund Credit</option>
            <option value="credit_topup">Verified Bank/UPI Deposit</option>
          </select>
          <input
            type="number"
            required
            min={1}
            step="0.01"
            value={creditAmount}
            onChange={(e) => setCreditAmount(e.target.value)}
            placeholder="Amount (₹)"
            className="px-3 py-2 text-xs tabular-nums border border-stone-200 rounded-lg"
          />
        </div>
        <input
          type="text"
          required
          minLength={4}
          maxLength={200}
          value={creditNote}
          onChange={(e) => setCreditNote(e.target.value)}
          placeholder="Audit note / order ID / payout reference"
          className="w-full px-3 py-2 text-xs border border-stone-200 rounded-lg"
        />
        <button
          type="submit"
          disabled={busyId === 'direct_credit' || wallets.length === 0}
          className="px-4 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50"
        >
          {busyId === 'direct_credit' ? 'Posting...' : 'Post Verified Wallet Credit'}
        </button>
      </form>
    </div>
  );
}
