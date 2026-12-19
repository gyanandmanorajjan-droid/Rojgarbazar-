import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { listCustomerOrders, updateOrderFulfillmentStatus } from '../lib/firestoreService';
import { formatInr, toMillis } from '../shared/businessRules';
import type { Order } from '../shared/types';

const STATUS_STEPS = ['pending_payment', 'confirmed', 'packed', 'shipped', 'delivered'] as const;

export function CustomerOrdersView({ onRequireSignIn }: { onRequireSignIn: () => void }) {
  const { authReady, firebaseUser } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listCustomerOrders(firebaseUser.uid);
      setOrders(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (authReady && firebaseUser) {
      void loadOrders();
    }
  }, [authReady, firebaseUser, loadOrders]);

  if (!firebaseUser) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-4">
        <h2 className="text-xl font-semibold text-stone-900">Sign In to Track Your Orders</h2>
        <p className="text-sm text-stone-600 max-w-md mx-auto">
          View real-time fulfillment milestones, verified payment receipts, and order history.
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
        >
          Sign In
        </button>
      </div>
    );
  }

  const handleCancelOrder = async (orderId: string) => {
    try {
      await updateOrderFulfillmentStatus(orderId, firebaseUser.uid, 'customer', 'cancelled');
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-stone-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">My Orders & Tracking</h1>
          <p className="text-sm text-stone-600 mt-1">
            Verified payment records and live seller fulfillment status.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOrders}
          className="px-3.5 py-2 text-xs font-medium border border-stone-200 bg-white rounded-lg hover:border-stone-300"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-32 bg-white border border-stone-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-xl p-10 text-center text-sm text-stone-600">
          You have not placed any orders yet.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const createdMs = toMillis(order.createdAt);
            const activeStepIdx = STATUS_STEPS.indexOf(
              order.orderStatus as (typeof STATUS_STEPS)[number],
            );
            const canCancel =
              order.orderStatus !== 'delivered' &&
              order.orderStatus !== 'cancelled' &&
              order.orderStatus !== 'refunded';

            return (
              <div
                key={order.id}
                className="bg-white border border-stone-200 rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-4">
                  <div>
                    <div className="text-xs font-mono text-stone-500">
                      Order {order.id} ·{' '}
                      {createdMs ? new Date(createdMs).toLocaleDateString('en-IN') : 'Just now'}
                    </div>
                    <div className="mt-1 text-sm text-stone-700">
                      Payment: <span className="font-medium capitalize">{order.paymentStatus}</span>{' '}
                      · Status:{' '}
                      <span className="font-medium capitalize">
                        {order.orderStatus.replace('_', ' ')}
                      </span>
                      {order.agentReferralCode ? ` · Agent ${order.agentReferralCode}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-stone-900 tabular-nums">
                      {formatInr(order.totalAmountInr)}
                    </div>
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => handleCancelOrder(order.id)}
                        className="mt-1 text-xs font-medium text-red-700 hover:underline"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Timeline */}
                {order.orderStatus !== 'cancelled' && order.orderStatus !== 'refunded' && (
                  <div className="grid grid-cols-5 gap-2 text-xs">
                    {STATUS_STEPS.map((step, idx) => {
                      const reached = activeStepIdx >= idx;
                      return (
                        <div key={step} className="space-y-1.5">
                          <div
                            className={`h-1.5 rounded-full ${
                              reached ? 'bg-[#0F4C5C]' : 'bg-stone-200'
                            }`}
                          />
                          <div
                            className={`capitalize truncate ${
                              reached ? 'text-stone-900 font-medium' : 'text-stone-400'
                            }`}
                          >
                            {step.replace('_', ' ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2 text-sm">
                  {order.items.map((item) => (
                    <div
                      key={`${order.id}_${item.productId}`}
                      className="flex items-center justify-between text-stone-700"
                    >
                      <span>
                        {item.title} × {item.quantity}
                      </span>
                      <span className="tabular-nums font-medium">
                        {formatInr(item.lineTotalInr)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
