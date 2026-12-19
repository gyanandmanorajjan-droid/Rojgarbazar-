import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiGet, apiPost } from '../lib/apiClient';
import {
  activateAdminTreasuryWallet,
  activateUserWallet,
  createWalletTopupRequest,
  createWalletWithdrawalRequest,
  getWalletProfile,
  listWalletTransactions,
  updateWalletUpiDetails,
} from '../lib/firestoreService';
import {
  detectUpiProvider,
  formatInr,
  isValidUpiVpa,
  toMillis,
} from '../shared/businessRules';
import type {
  UpiConfigStatus,
  UpiValidationResult,
  WalletProfile,
  WalletTransaction,
} from '../shared/types';
import { DirectUpiPaymentCard } from './DirectUpiPaymentCard';

export function WalletView({ onRequireSignIn }: { onRequireSignIn: () => void }) {
  const { authReady, firebaseUser, userProfile, isAdmin, gatewayStatus } = useAuth();
  const [wallet, setWallet] = useState<WalletProfile | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [upiConfig, setUpiConfig] = useState<UpiConfigStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'topup' | 'withdraw' | 'upi' | 'ledger'>('topup');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Activation & UPI link state
  const [upiIdInput, setUpiIdInput] = useState('');
  const [upiHolderInput, setUpiHolderInput] = useState('');
  const [upiCheck, setUpiCheck] = useState<UpiValidationResult | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Top-up state
  const [topupAmount, setTopupAmount] = useState('500');
  const [topupRef] = useState(() => `RBWT${Date.now().toString(36).toUpperCase()}`);

  // Withdrawal state
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');

  const loadWalletData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cfg = await apiGet<UpiConfigStatus>('/api/upi/config', false).catch(() => null);
      setUpiConfig(cfg);
      if (!firebaseUser) return;
      const [w, txns] = await Promise.all([
        getWalletProfile(firebaseUser.uid),
        listWalletTransactions(firebaseUser.uid),
      ]);
      setWallet(w);
      setTransactions(txns);
      if (w?.upiId) setUpiIdInput(w.upiId);
      if (w?.upiHolderName) setUpiHolderInput(w.upiHolderName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load wallet details.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (authReady) {
      void loadWalletData();
    }
  }, [authReady, loadWalletData]);

  useEffect(() => {
    if (isAdmin) {
      if (!upiHolderInput) setUpiHolderInput('Shyamveer');
      if (!upiIdInput && upiConfig?.merchantUpiVpa) setUpiIdInput(upiConfig.merchantUpiVpa);
      return;
    }
    if (userProfile && !upiHolderInput) {
      setUpiHolderInput(userProfile.displayName);
    }
  }, [isAdmin, userProfile, upiConfig?.merchantUpiVpa, upiHolderInput, upiIdInput]);



  const pendingAmount = useMemo(
    () =>
      transactions
        .filter((t) => t.status === 'pending_verification')
        .reduce((sum, t) => sum + t.amountInr, 0),
    [transactions],
  );

  const handleValidateUpi = async (candidate: string) => {
    setError(null);
    setUpiCheck(null);
    if (!candidate.trim()) return;
    try {
      const res = await apiPost<UpiValidationResult>('/api/upi/validate', { upiId: candidate });
      setUpiCheck(res);
    } catch {
      const valid = isValidUpiVpa(candidate);
      setUpiCheck({
        valid,
        normalizedVpa: candidate.trim().toLowerCase(),
        providerName: detectUpiProvider(candidate),
        reason: valid ? undefined : 'Enter a valid UPI ID such as name@okaxis or mobile@ybl.',
      });
    }
  };

  const handleActivateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || (!userProfile && !isAdmin)) {
      onRequireSignIn();
      return;
    }
    setBusyAction('activate');
    setError(null);
    setNotice(null);
    try {
      if (upiIdInput.trim() && !isValidUpiVpa(upiIdInput)) {
        setError('Enter a valid UPI ID (e.g., yadavshyamveer2738@ibl) or leave it blank to link later.');
        return;
      }
      if (isAdmin && upiIdInput.trim()) {
        const created = await activateAdminTreasuryWallet({
          adminUid: firebaseUser.uid,
          upiId: upiIdInput.trim(),
          upiHolderName: upiHolderInput.trim() || 'Shyamveer',
        });
        setWallet(created);
        setNotice(
          `Admin wallet activated & verified for ${created.upiHolderName || 'Shyamveer'} (${created.upiId}). Balance starts at ₹0 and only updates on verified transactions.`,
        );
      } else {
        const created = await activateUserWallet(
          firebaseUser.uid,
          isAdmin ? 'admin' : userProfile!.role,
          {
            upiId: upiIdInput.trim() || undefined,
            upiHolderName: upiHolderInput.trim() || userProfile?.displayName || 'Shyamveer',
          },
        );
        setWallet(created);
        setNotice(
          'Your RojgarBazar Wallet is now active. Balance starts at ₹0 and only updates on verified transactions.',
        );
      }
      await loadWalletData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate wallet.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || (!userProfile && !isAdmin)) return;
    setBusyAction('save_upi');
    setError(null);
    setNotice(null);
    try {
      await updateWalletUpiDetails({
        uid: firebaseUser.uid,
        actorRole: isAdmin ? 'admin' : userProfile!.role,
        upiId: upiIdInput,
        upiHolderName: upiHolderInput,
      });
      await handleValidateUpi(upiIdInput);
      setNotice(
        'Public UPI ID saved. Verification status has been reset until an administrator confirms the handle.',
      );
      await loadWalletData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save UPI ID.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDirectUpiTopupSubmit = async (utr: string, transactionRef: string) => {
    if (!firebaseUser || (!userProfile && !isAdmin)) return;
    const amt = Number(topupAmount);
    if (!Number.isFinite(amt) || amt < 10 || amt > 100000) {
      throw new Error('Enter a valid amount between ₹10 and ₹1,00,000.');
    }
    setError(null);
    setNotice(null);
    const txnId = await createWalletTopupRequest({
      walletUid: firebaseUser.uid,
      actorRole: isAdmin ? 'admin' : userProfile!.role,
      amountInr: amt,
      upiId: wallet?.upiId,
      utrReference: utr,
      referenceId: transactionRef,
      note: `Direct UPI top-up UTR ${utr}`,
    });
    setNotice(
      `Top-up request ${txnId} (UTR ${utr}) submitted for verification. Balance will be credited once receipt is confirmed${upiConfig?.bankLabel ? ` in ${upiConfig.bankLabel}` : ''}.`,
    );
    await loadWalletData();
  };

  const handleWithdrawRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !userProfile || !wallet) return;
    setError(null);
    setNotice(null);
    const amt = Number(withdrawAmount);
    if (!wallet.upiId || !isValidUpiVpa(wallet.upiId)) {
      setError('Link a valid UPI ID in the Linked UPI tab before requesting a withdrawal.');
      return;
    }
    if (!Number.isFinite(amt) || amt < 10 || amt > wallet.balanceInr) {
      setError(`Withdrawal amount must be between ₹10 and ${formatInr(wallet.balanceInr)}.`);
      return;
    }
    setBusyAction('withdraw');
    try {
      const txnId = await createWalletWithdrawalRequest({
        walletUid: firebaseUser.uid,
        actorRole: userProfile.role,
        amountInr: amt,
        upiId: wallet.upiId,
        note: withdrawNote.trim() || undefined,
      });
      setWithdrawAmount('');
      setWithdrawNote('');
      setNotice(
        `Withdrawal request ${txnId} (${formatInr(amt)} to ${wallet.upiId}) submitted for payout verification.`,
      );
      await loadWalletData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit withdrawal request.');
    } finally {
      setBusyAction(null);
    }
  };

  if (!firebaseUser || (!userProfile && !isAdmin)) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-4">
        <Wallet className="w-8 h-8 text-[#0F4C5C] mx-auto" />
        <h1 className="text-2xl font-semibold text-stone-900">RojgarBazar Wallet & UPI</h1>
        <p className="text-sm text-stone-600 max-w-lg mx-auto">
          Activate your INR wallet to link a verified UPI ID, track order refunds, receive agent
          commission payouts, and submit server-verified top-ups.
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
        >
          Sign In to Activate Wallet
        </button>
      </div>
    );
  }

  const walletActive = wallet?.status === 'active';
  const walletFrozen = wallet?.status === 'frozen';
  const cashfreeReady = Boolean(gatewayStatus?.providers?.cashfree?.checkoutReady);
  const directUpiReady = Boolean(upiConfig?.configured && upiConfig?.merchantUpiVpa);

  if (!loading && (!wallet || wallet.status === 'pending_activation')) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="bg-white border border-stone-200 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-stone-500">Wallet Activation · INR</div>
            <h1 className="text-2xl font-bold text-stone-900">
              Activate Your RojgarBazar Wallet & UPI
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              Your wallet keeps an auditable ledger of verified top-ups, refunds, agent commissions,
              and UPI withdrawal requests. Zero UPI PINs or bank passwords are ever requested or
              stored.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={handleActivateWallet} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Public UPI ID (Optional)
                </label>
                <input
                  type="text"
                  value={upiIdInput}
                  onChange={(e) => setUpiIdInput(e.target.value)}
                  onBlur={() => void handleValidateUpi(upiIdInput)}
                  placeholder="name@okaxis / mobile@ybl"
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
                {upiCheck && (
                  <p
                    className={`mt-1 text-xs ${upiCheck.valid ? 'text-emerald-700' : 'text-red-700'}`}
                  >
                    {upiCheck.valid ? upiCheck.providerName : upiCheck.reason}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Account Holder Name
                </label>
                <input
                  type="text"
                  value={upiHolderInput}
                  onChange={(e) => setUpiHolderInput(e.target.value)}
                  placeholder="Name as on bank account"
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
              </div>
            </div>

            <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 text-xs text-stone-600 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#0F4C5C] shrink-0 mt-0.5" />
              <span>
                Wallet balance starts at <strong className="text-stone-900">₹0</strong>. Credits are
                never simulated—every rupee is backed by a verified Cashfree payment, confirmed UPI
                UTR, refund, or approved commission payout.
              </span>
            </div>

            <button
              type="submit"
              disabled={busyAction === 'activate'}
              className="w-full sm:w-auto px-6 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 smooth-transition"
            >
              {busyAction === 'activate' ? 'Activating Wallet...' : 'Activate Wallet Now'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="bg-white border border-stone-200 rounded-xl p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="text-xs text-stone-500">
            RojgarBazar Wallet · Status:{' '}
            <span
              className={`font-semibold capitalize ${
                walletActive ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {wallet?.status || 'loading'}
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-stone-900">
            {wallet?.upiHolderName || userProfile?.displayName || 'Shyamveer'}&apos;s INR Wallet &amp; UPI
          </h1>
          <p className="mt-1 text-xs text-stone-600">
            Linked UPI:{' '}
            <span className="font-mono text-stone-900">{wallet?.upiId || 'Not linked yet'}</span>
            {wallet?.upiId && (
              <>
                {' · '}
                <span className={wallet.upiVerified ? 'text-emerald-700' : 'text-amber-700'}>
                  {wallet.upiVerified ? 'Verified Handle' : 'Pending Admin Verification'}
                </span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadWalletData()}
          className="px-3.5 py-2 border border-stone-200 bg-white text-xs font-medium rounded-lg hover:border-stone-300 inline-flex items-center gap-1.5 self-start lg:self-auto whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Wallet
        </button>
      </div>

      {walletFrozen && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          This wallet is temporarily frozen by compliance review. Top-ups, withdrawals, and UPI
          edits are paused until reactivated by an administrator.
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-stone-200 bg-white rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs text-stone-500">Available Balance</div>
          <div className="mt-1 text-2xl font-bold text-stone-900 tabular-nums">
            {formatInr(wallet?.balanceInr || 0)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Total Credited</div>
          <div className="mt-1 text-xl font-semibold text-stone-900 tabular-nums">
            {formatInr(wallet?.totalCreditedInr || 0)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Total Debited</div>
          <div className="mt-1 text-xl font-semibold text-stone-900 tabular-nums">
            {formatInr(wallet?.totalDebitedInr || 0)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Pending Verification</div>
          <div className="mt-1 text-xl font-semibold text-stone-900 tabular-nums">
            {formatInr(pendingAmount)}
          </div>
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

      {/* Tabs */}
      <div className="flex items-center gap-1.5 border-b border-stone-200 pb-3 overflow-x-auto">
        {(
          [
            { id: 'topup', label: 'Add Money (UPI)' },
            { id: 'withdraw', label: 'Withdraw to UPI' },
            { id: 'upi', label: 'Linked UPI ID' },
            { id: 'ledger', label: `Transactions (${transactions.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 smooth-transition ${
              tab === t.id
                ? 'bg-[#0F4C5C] text-white'
                : 'bg-white border border-stone-200 text-stone-700 hover:border-stone-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'topup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-stone-900">Add INR via UPI</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Supports PhonePe, Google Pay, Paytm, BHIM, and all NPCI UPI apps.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-stone-700">Amount (INR)</label>
              <input
                type="number"
                min={10}
                max={100000}
                step="1"
                disabled={walletFrozen}
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                className="w-full px-3 py-2.5 text-base font-semibold tabular-nums border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                {['500', '1000', '2500', '5000'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={walletFrozen}
                    onClick={() => setTopupAmount(preset)}
                    className={`px-3 py-1 text-xs rounded-md border tabular-nums ${
                      topupAmount === preset
                        ? 'border-[#0F4C5C] bg-[#0F4C5C]/5 text-[#0F4C5C] font-medium'
                        : 'border-stone-200 text-stone-600 hover:border-stone-300'
                    }`}
                  >
                    ₹{preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-stone-100">
              <div className="text-xs font-medium text-stone-700">Payment Verification Flow</div>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                Pay using the official PhonePe / UPI QR on the right and enter your 12-digit UTR.
                Credits are added only after Admin confirms bank receipt.
              </p>
              {!cashfreeReady && (
                <p className="text-[11px] text-stone-500 leading-relaxed">
                  Automated gateway checkout via Cashfree requires{' '}
                  <span className="font-mono">CASHFREE_APP_ID</span> &amp;{' '}
                  <span className="font-mono">CASHFREE_SECRET_KEY</span> on the server.
                </p>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            {directUpiReady ? (
              <DirectUpiPaymentCard
                upiConfig={upiConfig}
                amountInr={Number(topupAmount)}
                referenceId={topupRef}
                note={`RojgarBazar Wallet Top-Up (${wallet?.upiHolderName || userProfile?.displayName || 'Shyamveer'})`}
                disabled={walletFrozen}
                submitLabel="Submit UTR for Credit Approval"
                onSubmitUtr={handleDirectUpiTopupSubmit}
              />
            ) : (
              <div className="p-5 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900">
                Direct UPI collection is not configured on the server.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'withdraw' && (
        <form
          onSubmit={handleWithdrawRequest}
          className="bg-white border border-stone-200 rounded-xl p-6 max-w-xl space-y-4"
        >
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Withdraw Balance to UPI</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Payouts are reviewed and sent to your linked UPI ID. Available balance:{' '}
              <span className="font-semibold text-stone-900 tabular-nums">
                {formatInr(wallet?.balanceInr || 0)}
              </span>
            </p>
          </div>
          <div className="p-3 rounded-lg bg-stone-50 border border-stone-200 text-xs">
            Destination UPI:{' '}
            <span className="font-mono font-medium text-stone-900">
              {wallet?.upiId || 'Not linked — open Linked UPI ID tab'}
            </span>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Withdrawal Amount (INR)
            </label>
            <input
              type="number"
              required
              min={10}
              max={Math.max(10, wallet?.balanceInr || 0)}
              step="1"
              disabled={walletFrozen || (wallet?.balanceInr || 0) < 10 || !wallet?.upiId}
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              placeholder="Minimum ₹10"
              className="w-full px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Note (Optional)
            </label>
            <input
              type="text"
              maxLength={120}
              disabled={walletFrozen}
              value={withdrawNote}
              onChange={(e) => setWithdrawNote(e.target.value)}
              placeholder="Commission payout / refund withdrawal"
              className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
            />
          </div>
          <button
            type="submit"
            disabled={
              walletFrozen ||
              busyAction === 'withdraw' ||
              !wallet?.upiId ||
              (wallet?.balanceInr || 0) < 10
            }
            className="px-5 py-2.5 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 whitespace-nowrap"
          >
            {busyAction === 'withdraw' ? 'Submitting Request...' : 'Request UPI Withdrawal'}
          </button>
        </form>
      )}

      {tab === 'upi' && (
        <form
          onSubmit={handleSaveUpi}
          className="bg-white border border-stone-200 rounded-xl p-6 max-w-xl space-y-4"
        >
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Linked UPI Handle (VPA)</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Only your public UPI ID is stored. Never enter your UPI PIN, MPIN, or card CVV.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">UPI ID (VPA)</label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                disabled={walletFrozen}
                value={upiIdInput}
                onChange={(e) => setUpiIdInput(e.target.value)}
                placeholder="example@okaxis"
                className="flex-1 px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
              />
              <button
                type="button"
                onClick={() => void handleValidateUpi(upiIdInput)}
                className="px-3 py-2 border border-stone-200 rounded-lg text-xs font-medium text-stone-700 hover:border-stone-300 whitespace-nowrap"
              >
                Check Handle
              </button>
            </div>
            {upiCheck && (
              <p
                className={`mt-1.5 text-xs ${upiCheck.valid ? 'text-emerald-700' : 'text-red-700'}`}
              >
                {upiCheck.valid ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Valid VPA · {upiCheck.providerName}
                  </span>
                ) : (
                  upiCheck.reason
                )}
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">
              Bank Account Holder Name
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              disabled={walletFrozen}
              value={upiHolderInput}
              onChange={(e) => setUpiHolderInput(e.target.value)}
              placeholder="Full name as registered with bank"
              className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
            />
          </div>
          <button
            type="submit"
            disabled={walletFrozen || busyAction === 'save_upi'}
            className="px-5 py-2.5 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 whitespace-nowrap"
          >
            {busyAction === 'save_upi' ? 'Saving...' : 'Save UPI ID'}
          </button>
        </form>
      )}

      {tab === 'ledger' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-stone-200">
            <h2 className="text-base font-semibold text-stone-900">Wallet Transaction Ledger</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Append-only record of top-ups, withdrawals, refunds, and payouts.
            </p>
          </div>
          {transactions.length === 0 ? (
            <div className="p-10 text-center text-sm text-stone-500">
              No wallet transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-3 px-4">Type / Note</th>
                    <th className="py-3 px-4">Reference / UPI</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {transactions.map((txn) => {
                    const ts = toMillis(txn.createdAt);
                    const isCredit = txn.direction === 'credit';
                    return (
                      <tr key={txn.id} className="hover:bg-stone-50/60">
                        <td className="py-3 px-4">
                          <div className="font-medium text-stone-900 capitalize flex items-center gap-1.5 text-xs">
                            {isCredit ? (
                              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5 text-stone-600" />
                            )}
                            {txn.type.replace(/_/g, ' ')}
                          </div>
                          <div className="text-[11px] text-stone-500 mt-0.5">{txn.note}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-stone-600">
                          <div>{txn.utrReference || txn.paymentId || txn.referenceId || '—'}</div>
                          {txn.upiId && <div className="text-[11px] text-stone-400">{txn.upiId}</div>}
                        </td>
                        <td
                          className={`py-3 px-4 text-right tabular-nums font-semibold ${
                            isCredit ? 'text-emerald-700' : 'text-stone-900'
                          }`}
                        >
                          {isCredit ? '+' : '-'}
                          {formatInr(txn.amountInr)}
                        </td>
                        <td className="py-3 px-4 capitalize text-xs">
                          {txn.status.replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-stone-500 whitespace-nowrap">
                          {ts ? new Date(ts).toLocaleString('en-IN') : '—'}
                        </td>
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
