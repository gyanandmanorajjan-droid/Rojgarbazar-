import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost } from '../lib/apiClient';
import { adminMarkPaymentRefunded, adminVerifyPaymentRecord } from '../lib/firestoreService';
import { formatInr, toMillis } from '../shared/businessRules';
import type {
  GatewayStatus,
  GatewayWebhookEventSummary,
  PaymentRecord,
  UpiConfigStatus,
} from '../shared/types';

export function PaymentGatewaySystemPanel({
  adminUid,
  gatewayStatus,
  payments,
  onRefreshAll,
}: {
  adminUid: string;
  gatewayStatus: GatewayStatus | null;
  payments: PaymentRecord[];
  onRefreshAll: () => Promise<void>;
}) {
  const [webhookEvents, setWebhookEvents] = useState<GatewayWebhookEventSummary[]>([]);
  const [upiConfig, setUpiConfig] = useState<UpiConfigStatus | null>(null);
  const [showOfficialQr, setShowOfficialQr] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentRecord['status']>('all');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadWebhooks = useCallback(async () => {
    try {
      const [eventsRes, upiRes] = await Promise.all([
        apiGet<{ events: GatewayWebhookEventSummary[] }>('/api/payments/webhook-events', true),
        apiGet<UpiConfigStatus>('/api/upi/config', false).catch(() => null),
      ]);
      setWebhookEvents(eventsRes.events || []);
      setUpiConfig(upiRes);
    } catch {
      setWebhookEvents([]);
    }
  }, []);

  useEffect(() => {
    void loadWebhooks();
  }, [loadWebhooks]);

  const handleCopyWebhook = async (webhookPath: string) => {
    const fullUrl = `${window.location.origin}${webhookPath}`;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedPath(webhookPath);
    setTimeout(() => setCopiedPath(null), 1800);
  };

  const handleVerifyPayment = async (p: PaymentRecord) => {
    setBusyId(p.id);
    setFeedback(null);
    try {
      await adminVerifyPaymentRecord({
        adminUid,
        paymentId: p.id,
        gatewayPaymentId: p.gatewayPaymentId,
        verifiedVia: 'admin_reconciled',
      });
      setFeedback({
        type: 'ok',
        text: `Payment ${p.id} reconciled and marked verified.`,
      });
      await onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to verify payment.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleGatewayRefund = async (p: PaymentRecord) => {
    setBusyId(p.id);
    setFeedback(null);
    try {
      if (p.gateway === 'direct_upi') {
        await adminMarkPaymentRefunded({ adminUid, paymentId: p.id });
        setFeedback({
          type: 'ok',
          text: `Direct UPI payment ${p.id} marked refunded for offline bank/UPI settlement.`,
        });
        await onRefreshAll();
        return;
      }

      const providerStatus = gatewayStatus?.providers?.[p.gateway];
      if (!providerStatus?.checkoutReady) {
        await adminMarkPaymentRefunded({ adminUid, paymentId: p.id });
        setFeedback({
          type: 'ok',
          text: `Gateway secrets for ${p.gateway} are not configured; ledger record ${p.id} marked refunded for offline reconciliation.`,
        });
        await onRefreshAll();
        return;
      }

      const refundRes = await apiPost<{ gatewayRefundId: string }>('/api/payments/refund', {
        gateway: p.gateway,
        gatewayOrderId: p.gatewayOrderId,
        gatewayPaymentId: p.gatewayPaymentId,
        amountInr: p.amountInr,
        reason: 'Admin issued refund from Payment Gateway Console',
        idempotencyKey: `rf_${p.id}_${Date.now()}`,
      });

      await adminMarkPaymentRefunded({
        adminUid,
        paymentId: p.id,
        gatewayRefundId: refundRes.gatewayRefundId,
      });
      setFeedback({
        type: 'ok',
        text: `Gateway refund ${refundRes.gatewayRefundId} executed on ${p.gateway} and recorded.`,
      });
      await onRefreshAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Refund execution failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const filteredPayments = payments.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.id.toLowerCase().includes(q) ||
      p.gatewayOrderId.toLowerCase().includes(q) ||
      (p.gatewayPaymentId || '').toLowerCase().includes(q) ||
      p.referenceId.toLowerCase().includes(q)
    );
  });

  const providers = [
    {
      key: 'cashfree' as const,
      name: 'Cashfree Payments (India)',
      info: gatewayStatus?.providers?.cashfree,
      notes: 'Supports UPI Intent, Cards, NetBanking, and timestamped HMAC-SHA256 webhooks.',
    },
  ];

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

      {/* Active Direct PhonePe / UPI Receiving Account */}
      {upiConfig?.configured && upiConfig.merchantUpiVpa && (
        <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-stone-900">
                  Direct PhonePe / UPI Collection
                </h3>
                <span className="text-xs font-medium text-emerald-700">Active</span>
              </div>
              <p className="text-xs text-stone-500">
                Customers, sellers (₹500 membership), and wallet users can scan and pay directly,
                then submit their 12-digit UTR for your verification below.
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="font-mono font-semibold text-stone-900">
                  {upiConfig.merchantUpiVpa}
                </span>
                {upiConfig.bankLabel && (
                  <span className="text-stone-600">{upiConfig.bankLabel}</span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(upiConfig.merchantUpiVpa || '');
                  setCopiedPath('upi_vpa');
                  setTimeout(() => setCopiedPath(null), 1800);
                }}
                className="px-3 py-1.5 border border-stone-200 rounded-md text-xs font-medium text-stone-700 hover:border-stone-300 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedPath === 'upi_vpa' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedPath === 'upi_vpa' ? 'Copied UPI ID' : 'Copy UPI ID'}
              </button>
              {upiConfig.qrImagePath && (
                <button
                  type="button"
                  onClick={() => setShowOfficialQr((v) => !v)}
                  className="px-3 py-1.5 bg-[#0F4C5C] text-white rounded-md text-xs font-medium hover:bg-[#0B3B47] whitespace-nowrap"
                >
                  {showOfficialQr ? 'Hide Official QR' : 'View Official QR'}
                </button>
              )}
            </div>
          </div>

          {showOfficialQr && upiConfig.qrImagePath && (
            <div className="pt-4 border-t border-stone-100 flex flex-col sm:flex-row items-center gap-5">
              <img
                src={upiConfig.qrImagePath}
                alt={`Official PhonePe QR for ${upiConfig.merchantUpiVpa}`}
                className="w-[220px] max-h-[420px] object-contain rounded-xl border border-stone-200 bg-[#0B0B0D]"
              />
              <div className="text-xs text-stone-600 space-y-1.5">
                <div className="font-semibold text-stone-900">
                  Manual Verification Workflow
                </div>
                <p>
                  All Direct UPI payments appear in the ledger below with gateway{' '}
                  <span className="font-mono text-stone-900">DIRECT_UPI</span> and status{' '}
                  <span className="font-mono text-stone-900">created</span>. Check the matching UTR
                  in {upiConfig.bankLabel || 'your bank app'} before clicking{' '}
                  <strong>Verify</strong>.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Provider Health & Webhook Endpoints */}
      <div className="grid grid-cols-1 gap-6">
        {providers.map((item) => {
          const info = item.info;
          const webhookPath = info?.webhookPath || '/api/webhooks/cashfree';
          const isCopied = copiedPath === webhookPath;
          return (
            <div
              key={item.name}
              className="bg-white border border-stone-200 rounded-xl p-6 space-y-4 flex flex-col"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-stone-900">{item.name}</h3>
                  <p className="text-xs text-stone-500 mt-0.5">{item.notes}</p>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                    info?.configured
                      ? 'text-emerald-700'
                      : info?.checkoutReady
                        ? 'text-amber-700'
                        : 'text-stone-500'
                  }`}
                >
                  {info?.configured
                    ? `Active (${info.mode})`
                    : info?.checkoutReady
                      ? `Checkout Only (${info.mode})`
                      : 'Setup Required'}
                </span>
              </div>

              <div className="border-t border-stone-100 pt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Server Checkout API</span>
                  <span className="font-medium text-stone-800">
                    {info?.checkoutReady ? 'Ready' : 'Missing Key/Secret'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500">Signed Webhook Verification</span>
                  <span className="font-medium text-stone-800">
                    {info?.webhookReady ? 'Active (HMAC-SHA256)' : 'Missing Webhook Secret'}
                  </span>
                </div>
                {info && info.missingEnvVars.length > 0 && (
                  <div className="pt-1 font-mono text-amber-800">
                    Missing secrets: {info.missingEnvVars.join(', ')}
                  </div>
                )}
              </div>

              <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100">
                <code className="text-xs font-mono text-stone-600 truncate">{webhookPath}</code>
                <button
                  type="button"
                  onClick={() => handleCopyWebhook(webhookPath)}
                  className="px-2.5 py-1.5 border border-stone-200 rounded-md text-xs font-medium text-stone-700 hover:border-stone-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {isCopied ? 'Copied URL' : 'Copy Webhook URL'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Security Guarantees Summary */}
      <div className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#0F4C5C] shrink-0 mt-0.5" />
          <div className="text-xs text-stone-600 leading-relaxed">
            <span className="font-semibold text-stone-900">Zero-Trust Payment Policy:</span> No
            card or UPI credentials are stored on RojgarBazar. Client payment callbacks are never
            trusted without server HMAC verification, auto-capture confirmation, and server-to-server
            gateway reconciliation.
          </div>
        </div>
        <button
          type="button"
          onClick={() => Promise.all([loadWebhooks(), onRefreshAll()])}
          className="px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-medium text-stone-700 hover:border-stone-300 inline-flex items-center gap-1.5 shrink-0 self-start md:self-auto whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Gateway Data
        </button>
      </div>

      {/* Firestore Payment Ledger */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              Payment Gateway Transaction Ledger
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Deduplicated by idempotency keys across orders and ₹500 seller memberships.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order or payment ID..."
              className="px-3 py-1.5 text-xs border border-stone-200 rounded-lg w-48"
            />
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | PaymentRecord['status'])
              }
              className="px-2.5 py-1.5 text-xs border border-stone-200 rounded-lg bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="created">Created</option>
              <option value="verified">Verified</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>

        {filteredPayments.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No payment gateway transactions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-3 px-4">Gateway / Order ID</th>
                  <th className="py-3 px-4">Purpose</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredPayments.map((p) => {
                  const ts = toMillis(p.createdAt);
                  return (
                    <tr key={p.id} className="hover:bg-stone-50/60">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-medium text-stone-900">
                          {p.gateway.toUpperCase()} · {p.gatewayOrderId}
                        </div>
                        <div className="font-mono text-[11px] text-stone-400">
                          {p.gatewayPaymentId || p.id} ·{' '}
                          {ts ? new Date(ts).toLocaleDateString('en-IN') : '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">
                        {p.purpose.replace('_', ' ')}
                        <div className="font-mono text-[11px] text-stone-400">
                          {p.referenceId}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-medium">
                        {formatInr(p.amountInr)}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize text-stone-600">
                        {(p.verifiedVia || 'pending').replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize font-medium">{p.status}</td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {p.status === 'created' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handleVerifyPayment(p)}
                            className="px-2.5 py-1 bg-[#0F4C5C] text-white text-xs rounded-md disabled:opacity-50"
                          >
                            Verify
                          </button>
                        )}
                        {p.status === 'verified' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handleGatewayRefund(p)}
                            className="px-2.5 py-1 border border-red-200 text-red-700 text-xs rounded-md disabled:opacity-50"
                          >
                            Refund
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

      {/* Signed Webhook Diagnostics */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-stone-200">
          <h3 className="text-base font-semibold text-stone-900">
            Verified Incoming Webhook Events
          </h3>
          <p className="text-xs text-stone-500 mt-0.5">
            Real-time server log of HMAC-SHA256 verified Cashfree webhooks (duplicate replays
            blocked).
          </p>
        </div>
        {webhookEvents.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No signed webhook deliveries received on this server instance yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                <tr>
                  <th className="py-2.5 px-4">Provider</th>
                  <th className="py-2.5 px-4">Event / Details</th>
                  <th className="py-2.5 px-4">Order / Refund ID</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4 text-right">Verified At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {webhookEvents.map((ev) => (
                  <tr key={ev.eventId}>
                    <td className="py-2.5 px-4 text-xs uppercase font-medium">{ev.provider}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-xs text-stone-900">{ev.event}</div>
                      {(ev.status || ev.method) && (
                        <div className="text-[11px] text-stone-500 capitalize">
                          {[ev.status, ev.method ? ev.method.toUpperCase() : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-stone-700">
                      <div>{ev.gatewayOrderId || ev.gatewayPaymentId || '—'}</div>
                      {ev.gatewayRefundId && (
                        <div className="text-[11px] text-stone-500">
                          Refund: {ev.gatewayRefundId}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {typeof ev.amountInr === 'number' ? formatInr(ev.amountInr) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-stone-500">
                      {new Date(ev.verifiedAt).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

