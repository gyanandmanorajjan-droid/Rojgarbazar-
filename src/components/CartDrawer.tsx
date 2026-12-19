import React, { useEffect, useMemo, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiGet, apiPost } from '../lib/apiClient';
import { createOrder, createPaymentIntentRecord } from '../lib/firestoreService';
import { formatInr, roundInr } from '../shared/businessRules';
import type { PaymentGatewayProvider, UpiConfigStatus } from '../shared/types';
import { DirectUpiPaymentCard } from './DirectUpiPaymentCard';
import type { CartEntry } from './MarketplaceView';
import { PaymentGatewayNotice } from './PaymentGatewayNotice';

interface GatewayWindow extends Window {
  Cashfree?: (opts: { mode: 'sandbox' | 'production' }) => {
    checkout: (opts: {
      paymentSessionId: string;
      redirectTarget?: string;
    }) => Promise<{ error?: { message?: string }; paymentDetails?: unknown }>;
  };
}

export function CartDrawer({
  open,
  onClose,
  items,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onRequireSignIn,
  onOrderCreated,
}: {
  open: boolean;
  onClose: () => void;
  items: CartEntry[];
  onUpdateQty: (productId: string, qty: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onRequireSignIn: () => void;
  onOrderCreated: () => void;
}) {
  const { firebaseUser, userProfile, gatewayStatus } = useAuth();
  const [selectedGateway, setSelectedGateway] = useState<PaymentGatewayProvider>('direct_upi');
  const [upiConfig, setUpiConfig] = useState<UpiConfigStatus | null>(null);
  const [pendingDirectOrder, setPendingDirectOrder] = useState<{
    orderId: string;
    amountInr: number;
    transactionRef: string;
  } | null>(null);
  const [shippingName, setShippingName] = useState('');
  const [shippingPhone, setShippingPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingPincode, setShippingPincode] = useState('');
  const [agentReferralCode, setAgentReferralCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    apiGet<UpiConfigStatus>('/api/upi/config', false)
      .then((cfg) => setUpiConfig(cfg))
      .catch(() => setUpiConfig(null));
  }, [open]);

  const distinctSellers = useMemo(
    () => Array.from(new Set(items.map((i) => i.product.sellerId))),
    [items],
  );
  const hasMultipleSellers = distinctSellers.length > 1;
  const subtotalInr = useMemo(
    () => roundInr(items.reduce((sum, i) => sum + i.product.priceInr * i.quantity, 0)),
    [items],
  );

  if (!open) return null;

  const activeProviders = gatewayStatus?.activeProviders || [];
  const directUpiReady = Boolean(upiConfig?.configured && upiConfig?.merchantUpiVpa);
  const effectiveGateway: PaymentGatewayProvider =
    selectedGateway === 'direct_upi'
      ? 'direct_upi'
      : activeProviders.includes(selectedGateway)
        ? selectedGateway
        : directUpiReady
          ? 'direct_upi'
          : activeProviders[0] || selectedGateway;
  const gatewayReady =
    effectiveGateway === 'direct_upi'
      ? directUpiReady
      : activeProviders.includes(effectiveGateway);

  const handleDirectOrderUtrSubmit = async (utr: string, transactionRef: string) => {
    if (!firebaseUser || !pendingDirectOrder) return;
    setError(null);
    const idempotencyKey = `ord_${pendingDirectOrder.orderId}_${utr}`;
    await createPaymentIntentRecord({
      payerUid: firebaseUser.uid,
      purpose: 'order_checkout',
      referenceId: pendingDirectOrder.orderId,
      gateway: 'direct_upi',
      gatewayOrderId: transactionRef,
      gatewayPaymentId: utr,
      amountInr: pendingDirectOrder.amountInr,
      idempotencyKey,
    });
    setStatusMessage(
      `Order ${pendingDirectOrder.orderId} UTR ${utr} submitted for verification. Fulfillment begins once Admin confirms receipt${upiConfig?.bankLabel ? ` in ${upiConfig.bankLabel}` : ''}.`,
    );
    setPendingDirectOrder(null);
    onOrderCreated();
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (!firebaseUser || !userProfile) {
      onRequireSignIn();
      return;
    }

    if (items.length === 0) return;
    if (hasMultipleSellers) {
      setError('Please checkout items from one seller at a time for accurate order tracking.');
      return;
    }
    if (!/^[0-9]{6}$/.test(shippingPincode.trim())) {
      setError('Please enter a valid 6-digit Indian PIN code.');
      return;
    }

    setSubmitting(true);
    try {
      const sellerId = items[0].product.sellerId;
      const orderItems = items.map((entry) => ({
        productId: entry.product.id,
        title: entry.product.title,
        sku: entry.product.sku,
        quantity: entry.quantity,
        unitPriceInr: entry.product.priceInr,
        lineTotalInr: roundInr(entry.product.priceInr * entry.quantity),
      }));

      const orderId = await createOrder({
        customerId: firebaseUser.uid,
        sellerId,
        agentReferralCode: agentReferralCode.trim() || undefined,
        items: orderItems,
        subtotalInr,
        totalAmountInr: subtotalInr,
        shippingName: shippingName || userProfile.displayName,
        shippingPhone,
        shippingAddress,
        shippingPincode,
      });

      if (effectiveGateway === 'direct_upi' && directUpiReady) {
        const ref = `RBORD${orderId.replace(/[^a-zA-Z0-9]/g, '').slice(-12).toUpperCase()}`;
        setPendingDirectOrder({
          orderId,
          amountInr: subtotalInr,
          transactionRef: ref,
        });
        setStatusMessage(
          `Order ${orderId} created. Complete your PhonePe / UPI payment below and submit the 12-digit UTR to verify.`,
        );
        onClearCart();
        onOrderCreated();
        return;
      }

      if (!gatewayReady) {
        setStatusMessage(
          `Order ${orderId} saved as Pending Payment. Online payment verification requires Cashfree server credentials.`,
        );
        onClearCart();
        onOrderCreated();
        return;
      }

      const idempotencyKey = `ord_${orderId}_${Date.now()}`;
      const gwOrder = await apiPost<{
        gateway: PaymentGatewayProvider;
        gatewayOrderId: string;
        currency: string;
        cashfreeMode?: 'sandbox' | 'production';
        paymentSessionId?: string;
      }>('/api/payments/create-order', {
        gateway: effectiveGateway,
        purpose: 'order_checkout',
        referenceId: orderId,
        amountInr: subtotalInr,
        idempotencyKey,
        customerPhone: shippingPhone,
      });

      await createPaymentIntentRecord({
        payerUid: firebaseUser.uid,
        purpose: 'order_checkout',
        referenceId: orderId,
        gateway: effectiveGateway,
        gatewayOrderId: gwOrder.gatewayOrderId,
        amountInr: subtotalInr,
        idempotencyKey,
      });

      const CashfreeInit = (window as GatewayWindow).Cashfree;
      if (!CashfreeInit || !gwOrder.paymentSessionId) {
        setError('Cashfree Checkout SDK failed to initialize. Please refresh and retry.');
        return;
      }
      const cf = CashfreeInit({ mode: gwOrder.cashfreeMode || 'sandbox' });
      const cfOutcome = await cf.checkout({
        paymentSessionId: gwOrder.paymentSessionId,
        redirectTarget: '_modal',
      });
      if (cfOutcome.error) {
        setError(cfOutcome.error.message || 'Cashfree checkout cancelled or failed.');
        return;
      }
      await apiPost('/api/payments/verify', {
        gateway: 'cashfree',
        purpose: 'order_checkout',
        referenceId: orderId,
        gatewayOrderId: gwOrder.gatewayOrderId,
        expectedAmountInr: subtotalInr,
        idempotencyKey,
        hasAgent: Boolean(agentReferralCode.trim()),
      });
      setStatusMessage(
        `Order ${orderId} payment confirmed server-to-server via Cashfree Payments.`,
      );
      onClearCart();
      onOrderCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex justify-end">
      <div className="bg-white border-l border-stone-200 w-full max-w-md h-full flex flex-col">
        <div className="p-5 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Shopping Bag</h2>
            <p className="text-xs text-stone-500 tabular-nums">
              {items.reduce((s, i) => s + i.quantity, 0)} item(s)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shopping bag"
            className="p-2 text-stone-500 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {statusMessage && (
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
              {statusMessage}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}

          {pendingDirectOrder && directUpiReady && (
            <DirectUpiPaymentCard
              upiConfig={upiConfig}
              amountInr={pendingDirectOrder.amountInr}
              referenceId={pendingDirectOrder.transactionRef}
              note={`RojgarBazar Order ${pendingDirectOrder.orderId}`}
              compact
              submitLabel="Submit Order UTR"
              onSubmitUtr={handleDirectOrderUtrSubmit}
            />
          )}

          {items.length === 0 ? (
            !pendingDirectOrder && (
              <div className="py-16 text-center text-sm text-stone-500">
                Your shopping bag is currently empty.
              </div>
            )
          ) : (
            <>
              <div className="divide-y divide-stone-200 border border-stone-200 rounded-xl">
                {items.map((entry) => (
                  <div key={entry.product.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-stone-900 truncate">
                        {entry.product.title}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5">
                        {entry.product.sellerName} · {formatInr(entry.product.priceInr)}
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <div className="flex items-center border border-stone-200 rounded-md">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQty(entry.product.id, Math.max(1, entry.quantity - 1))
                            }
                            className="px-2.5 py-1 text-xs text-stone-700"
                          >
                            -
                          </button>
                          <span className="px-2.5 py-1 text-xs font-mono tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQty(
                                entry.product.id,
                                Math.min(entry.product.stock, entry.quantity + 1),
                              )
                            }
                            className="px-2.5 py-1 text-xs text-stone-700"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(entry.product.id)}
                          aria-label={`Remove ${entry.product.title}`}
                          className="p-1.5 text-stone-400 hover:text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="text-sm font-semibold text-stone-900 tabular-nums shrink-0">
                      {formatInr(entry.product.priceInr * entry.quantity)}
                    </div>
                  </div>
                ))}
              </div>

              {hasMultipleSellers && (
                <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900">
                  Your bag contains items from multiple sellers. Please remove extra sellers to
                  place a verified single-seller order.
                </div>
              )}

              {/* Gateway Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-stone-700">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'direct_upi', label: 'PhonePe / UPI', ready: directUpiReady },
                      {
                        id: 'cashfree',
                        label: 'Cashfree',
                        ready: activeProviders.includes('cashfree'),
                      },
                    ] as const
                  ).map((gw) => (
                    <button
                      key={gw.id}
                      type="button"
                      onClick={() => setSelectedGateway(gw.id)}
                      className={`p-2.5 rounded-lg border text-left smooth-transition ${
                        effectiveGateway === gw.id
                          ? 'border-[#0F4C5C] bg-[#0F4C5C]/5'
                          : 'border-stone-200 bg-white'
                      }`}
                    >
                      <div className="text-[11px] font-semibold text-stone-900 leading-tight">
                        {gw.label}
                      </div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          gw.ready ? 'text-emerald-700' : 'text-stone-500'
                        }`}
                      >
                        {gw.id === 'direct_upi' && gw.ready
                          ? 'QR + UTR'
                          : gw.ready
                            ? 'Ready'
                            : 'Setup Req.'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <PaymentGatewayNotice
                gatewayStatus={gatewayStatus}
                contextLabel="Order Checkout"
              />

              <form id="checkout-form" onSubmit={handleCheckout} className="space-y-3">
                <h3 className="text-sm font-semibold text-stone-900">Delivery & Attribution</h3>
                <input
                  type="text"
                  required
                  value={shippingName}
                  onChange={(e) => setShippingName(e.target.value)}
                  placeholder="Recipient Full Name"
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="tel"
                    required
                    minLength={10}
                    value={shippingPhone}
                    onChange={(e) => setShippingPhone(e.target.value)}
                    placeholder="Mobile Number"
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                  />
                  <input
                    type="text"
                    required
                    pattern="[0-9]{6}"
                    value={shippingPincode}
                    onChange={(e) => setShippingPincode(e.target.value)}
                    placeholder="6-digit PIN"
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                  />
                </div>
                <textarea
                  required
                  rows={2}
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Full Street Address, Landmark, City, State"
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
                <input
                  type="text"
                  value={agentReferralCode}
                  onChange={(e) => setAgentReferralCode(e.target.value)}
                  placeholder="Agent Referral Code (Optional, e.g. RB-XXXX-YYYY)"
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
              </form>
            </>
          )}
        </div>

        {items.length > 0 && (
          <div className="p-5 border-t border-stone-200 bg-stone-50 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-stone-600">Order Total</span>
              <span className="text-lg font-bold text-stone-900 tabular-nums">
                {formatInr(subtotalInr)}
              </span>
            </div>
            <button
              type="submit"
              form="checkout-form"
              disabled={submitting || hasMultipleSellers}
              className="w-full py-2.5 px-4 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 smooth-transition"
            >
              {!firebaseUser
                ? 'Sign In to Checkout'
                : submitting
                  ? 'Processing...'
                  : effectiveGateway === 'direct_upi' && directUpiReady
                    ? 'Place Order & Show PhonePe QR'
                    : gatewayReady
                      ? 'Pay via Cashfree'
                      : 'Save Pending-Payment Order'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
