import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit3, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiGet, apiPost } from '../lib/apiClient';
import {
  createMembershipRecord,
  createPaymentIntentRecord,
  createProduct,
  listSellerMemberships,
  listSellerOrders,
  listSellerProducts,
  listUserPayments,
  removeProduct,
  updateOrderFulfillmentStatus,
  updateProduct,
  updateSellerBusinessProfile,
} from '../lib/firestoreService';
import { formatInr, isSellerMembershipActive, toMillis } from '../shared/businessRules';
import { PRODUCT_CATEGORIES } from '../shared/types';
import type {
  MembershipRecord,
  Order,
  PaymentGatewayProvider,
  PaymentRecord,
  Product,
  ProductCategory,
  ProductStatus,
  UpiConfigStatus,
} from '../shared/types';
import { DirectUpiPaymentCard } from './DirectUpiPaymentCard';
import { PaymentGatewayNotice } from './PaymentGatewayNotice';

interface GatewayWindow extends Window {
  Cashfree?: (opts: { mode: 'sandbox' | 'production' }) => {
    checkout: (opts: {
      paymentSessionId: string;
      redirectTarget?: string;
    }) => Promise<{ error?: { message?: string } }>;
  };
}

export function SellerDashboardView({
  onRequireSignIn,
}: {
  onRequireSignIn: (role: 'seller') => void;
}) {
  const { authReady, firebaseUser, userProfile, sellerProfile, gatewayStatus, refreshProfiles } =
    useAuth();
  const [tab, setTab] = useState<'inventory' | 'orders' | 'membership' | 'profile'>('inventory');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [memberships, setMemberships] = useState<MembershipRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedGateway, setSelectedGateway] = useState<PaymentGatewayProvider>('direct_upi');
  const [upiConfig, setUpiConfig] = useState<UpiConfigStatus | null>(null);
  const [membershipRef] = useState(() => `RBMEM${Date.now().toString(36).toUpperCase()}`);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Product form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ProductCategory>('Handloom & Textiles');
  const [priceInr, setPriceInr] = useState('');
  const [stock, setStock] = useState('');
  const [sku, setSku] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [description, setDescription] = useState('');
  const [prodStatus, setProdStatus] = useState<ProductStatus>('active');
  const [savingProduct, setSavingProduct] = useState(false);

  // Profile form state
  const [bizName, setBizName] = useState('');
  const [bizCity, setBizCity] = useState('');
  const [bizState, setBizState] = useState('');
  const [bizGstin, setBizGstin] = useState('');

  const membershipActive = isSellerMembershipActive(sellerProfile);
  const expiresMs = toMillis(sellerProfile?.membershipExpiresAt);

  const loadSellerData = useCallback(async () => {
    if (!firebaseUser || userProfile?.role !== 'seller') return;
    setLoading(true);
    setError(null);
    try {
      const [prods, ords, mems, pays, upiCfg] = await Promise.all([
        listSellerProducts(firebaseUser.uid),
        listSellerOrders(firebaseUser.uid),
        listSellerMemberships(firebaseUser.uid),
        listUserPayments(firebaseUser.uid),
        apiGet<UpiConfigStatus>('/api/upi/config', false).catch(() => null),
      ]);
      setProducts(prods);
      setOrders(ords);
      setMemberships(mems);
      setPayments(pays);
      setUpiConfig(upiCfg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load seller dashboard.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, userProfile?.role]);

  useEffect(() => {
    if (sellerProfile) {
      setBizName(sellerProfile.businessName);
      setBizCity(sellerProfile.city);
      setBizState(sellerProfile.state);
      setBizGstin(sellerProfile.gstin || '');
    }
  }, [sellerProfile]);

  useEffect(() => {
    if (authReady && firebaseUser && userProfile?.role === 'seller') {
      void loadSellerData();
    }
  }, [authReady, firebaseUser, userProfile?.role, loadSellerData]);

  const totalVerifiedSales = useMemo(
    () =>
      orders
        .filter((o) => o.paymentStatus === 'verified' && o.orderStatus !== 'refunded')
        .reduce((s, o) => s + o.totalAmountInr, 0),
    [orders],
  );

  if (!firebaseUser || !userProfile) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-4">
        <h1 className="text-2xl font-semibold text-stone-900">RojgarBazar Seller Portal</h1>
        <p className="text-sm text-stone-600 max-w-lg mx-auto">
          Register as a verified seller with a ₹500 annual membership (valid 12 months) to upload
          products, manage inventory, and fulfill customer orders.
        </p>
        <button
          type="button"
          onClick={() => onRequireSignIn('seller')}
          className="px-5 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
        >
          Sign In / Register as Seller
        </button>
      </div>
    );
  }

  if (userProfile.role !== 'seller' || !sellerProfile) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-3">
        <h2 className="text-xl font-semibold text-stone-900">Seller Role Required</h2>
        <p className="text-sm text-stone-600">
          Your signed-in account ({userProfile.email}) is registered as{' '}
          <span className="font-medium capitalize">{userProfile.role}</span>. Only Seller accounts
          can access seller inventory and membership management.
        </p>
      </div>
    );
  }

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

  const handleDirectUpiMembershipSubmit = async (utr: string, transactionRef: string) => {
    setError(null);
    setNotice(null);
    const purpose =
      sellerProfile.membershipStatus === 'active' || sellerProfile.membershipStatus === 'expired'
        ? 'seller_renewal'
        : 'seller_membership';
    const membershipId = await createMembershipRecord(firebaseUser.uid);
    const idempotencyKey = `mem_${membershipId}_${utr}`;
    await createPaymentIntentRecord({
      payerUid: firebaseUser.uid,
      purpose,
      referenceId: membershipId,
      gateway: 'direct_upi',
      gatewayOrderId: transactionRef,
      gatewayPaymentId: utr,
      amountInr: 500,
      idempotencyKey,
    });
    setNotice(
      `Membership request ${membershipId} (₹500 / 12 months) recorded with UTR ${utr}. Status remains Pending Verification until Admin confirms receipt${upiConfig?.bankLabel ? ` in ${upiConfig.bankLabel}` : ''}.`,
    );
    await loadSellerData();
  };

  const handleMembershipCheckout = async () => {
    setError(null);
    setNotice(null);
    if (effectiveGateway === 'direct_upi') {
      setTab('membership');
      return;
    }
    try {
      const purpose =
        sellerProfile.membershipStatus === 'active' || sellerProfile.membershipStatus === 'expired'
          ? 'seller_renewal'
          : 'seller_membership';
      const membershipId = await createMembershipRecord(firebaseUser.uid);

      if (!gatewayReady) {
        setNotice(
          `Membership request ${membershipId} (₹500 / 12 months) recorded as Pending Payment. Online verification requires Cashfree server keys, or an Admin can verify bank/UPI receipt in the Admin Console.`,
        );
        await loadSellerData();
        return;
      }

      const idempotencyKey = `mem_${membershipId}_${Date.now()}`;
      const gwOrder = await apiPost<{
        gateway: PaymentGatewayProvider;
        gatewayOrderId: string;
        currency: string;
        cashfreeMode?: 'sandbox' | 'production';
        paymentSessionId?: string;
      }>('/api/payments/create-order', {
        gateway: effectiveGateway,
        purpose,
        referenceId: membershipId,
        amountInr: 500,
        idempotencyKey,
      });

      await createPaymentIntentRecord({
        payerUid: firebaseUser.uid,
        purpose,
        referenceId: membershipId,
        gateway: effectiveGateway,
        gatewayOrderId: gwOrder.gatewayOrderId,
        amountInr: 500,
        idempotencyKey,
      });

      const CashfreeInit = (window as GatewayWindow).Cashfree;
      if (!CashfreeInit || !gwOrder.paymentSessionId) {
        setError('Cashfree Checkout SDK failed to initialize.');
        return;
      }
      const cf = CashfreeInit({ mode: gwOrder.cashfreeMode || 'sandbox' });
      const cfOutcome = await cf.checkout({
        paymentSessionId: gwOrder.paymentSessionId,
        redirectTarget: '_modal',
      });
      if (cfOutcome.error) {
        setError(cfOutcome.error.message || 'Cashfree checkout cancelled.');
        return;
      }
      await apiPost('/api/payments/verify', {
        gateway: 'cashfree',
        purpose,
        referenceId: membershipId,
        gatewayOrderId: gwOrder.gatewayOrderId,
        expectedAmountInr: 500,
        idempotencyKey,
      });
      setNotice(
        `Membership payment ${gwOrder.gatewayOrderId} verified server-to-server via Cashfree.`,
      );
      await Promise.all([loadSellerData(), refreshProfiles()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initiate membership payment.');
    }
  };

  const resetProductForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('Handloom & Textiles');
    setPriceInr('');
    setStock('');
    setSku('');
    setImageUrl('');
    setDescription('');
    setProdStatus('active');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!membershipActive) {
      setError('Active ₹500 annual membership is required to upload or edit products.');
      return;
    }
    setError(null);
    setNotice(null);
    setSavingProduct(true);
    try {
      const payload = {
        title,
        category,
        description,
        priceInr: Number(priceInr),
        stock: Number(stock),
        sku,
        imageUrl: imageUrl.trim() || undefined,
        status: prodStatus,
      };
      if (editingId) {
        await updateProduct(editingId, firebaseUser.uid, payload);
        setNotice('Product updated.');
      } else {
        await createProduct({
          sellerId: firebaseUser.uid,
          sellerName: sellerProfile.businessName,
          ...payload,
        });
        setNotice('Product published to catalog.');
      }
      resetProductForm();
      await loadSellerData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleEditProduct = (p: Product) => {
    setEditingId(p.id);
    setTitle(p.title);
    setCategory(p.category);
    setPriceInr(String(p.priceInr));
    setStock(String(p.stock));
    setSku(p.sku);
    setImageUrl(p.imageUrl || '');
    setDescription(p.description);
    setProdStatus(p.status);
  };

  const handleDeleteProduct = async (productId: string) => {
    setError(null);
    try {
      await removeProduct(productId, firebaseUser.uid, 'seller');
      await loadSellerData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete product.');
    }
  };

  const handleSaveBusinessProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await updateSellerBusinessProfile(firebaseUser.uid, {
        businessName: bizName,
        city: bizCity,
        state: bizState,
        gstin: bizGstin,
      });
      await refreshProfiles();
      setNotice('Seller business profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save business profile.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header & Membership Status Banner */}
      <div className="bg-white border border-stone-200 rounded-xl p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="text-xs text-stone-500">
            Seller Studio · {sellerProfile.city}, {sellerProfile.state}
            {sellerProfile.gstin ? ` · GSTIN ${sellerProfile.gstin}` : ''}
          </div>
          <h1 className="mt-1 text-2xl font-bold text-stone-900">{sellerProfile.businessName}</h1>
          <div className="mt-2 text-sm text-stone-700">
            Membership Status:{' '}
            <span
              className={`font-semibold ${
                membershipActive ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {membershipActive
                ? `Active (Expires ${expiresMs ? new Date(expiresMs).toLocaleDateString('en-IN') : '—'})`
                : sellerProfile.membershipStatus.replace('_', ' ').toUpperCase()}
            </span>
          </div>
          {!membershipActive && (
            <p className="mt-2 text-xs text-amber-800 max-w-2xl">
              Account locked for selling: expired or pending-payment sellers cannot upload products
              or accept new orders until the ₹500 annual membership (12 months) is verified.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={loadSellerData}
            className="px-3.5 py-2 border border-stone-200 rounded-lg text-xs font-medium text-stone-700 hover:border-stone-300 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleMembershipCheckout}
            className="px-4 py-2.5 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition whitespace-nowrap"
          >
            {membershipActive ? 'Renew Membership (₹500 / 12 mo)' : 'Pay ₹500 Annual Membership'}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-stone-200 bg-white rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs text-stone-500">Verified Sales Volume</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
            {formatInr(totalVerifiedSales)}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Active Products</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">
            {products.filter((p) => p.status === 'active').length}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Total Orders</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">{orders.length}</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Annual Fee</div>
          <div className="mt-1 text-xl font-bold text-stone-900 tabular-nums">₹500 / 12 mo</div>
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

      {/* Segmented Navigation */}
      <div className="flex items-center gap-1.5 border-b border-stone-200 pb-3 overflow-x-auto">
        {(
          [
            { id: 'inventory', label: 'Products & Inventory' },
            { id: 'orders', label: 'Orders & Fulfillment' },
            { id: 'membership', label: 'Membership & Payments' },
            { id: 'profile', label: 'Business Profile' },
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

      {tab === 'inventory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-900">
                {editingId ? 'Edit Product' : 'Upload New Product'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetProductForm}
                  className="text-xs text-stone-500 hover:text-stone-900"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <form onSubmit={handleSaveProduct} className="space-y-3">
              <input
                type="text"
                required
                minLength={3}
                disabled={!membershipActive}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Product Title"
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg disabled:bg-stone-100"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  disabled={!membershipActive}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ProductCategory)}
                  className="px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white disabled:bg-stone-100"
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  disabled={!membershipActive}
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="SKU (e.g. KLC-001)"
                  className="px-3 py-2 text-sm font-mono uppercase border border-stone-200 rounded-lg disabled:bg-stone-100"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <input
                  type="number"
                  required
                  min={1}
                  step="0.01"
                  disabled={!membershipActive}
                  value={priceInr}
                  onChange={(e) => setPriceInr(e.target.value)}
                  placeholder="Price (₹)"
                  className="px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg disabled:bg-stone-100"
                />
                <input
                  type="number"
                  required
                  min={0}
                  step={1}
                  disabled={!membershipActive}
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  placeholder="Stock"
                  className="px-3 py-2 text-sm tabular-nums border border-stone-200 rounded-lg disabled:bg-stone-100"
                />
                <select
                  disabled={!membershipActive}
                  value={prodStatus}
                  onChange={(e) => setProdStatus(e.target.value as ProductStatus)}
                  className="px-3 py-2 text-sm border border-stone-200 rounded-lg bg-white disabled:bg-stone-100"
                >
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <input
                type="url"
                disabled={!membershipActive}
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Product Image URL (optional; category studio photo used if empty)"
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg disabled:bg-stone-100"
              />
              <textarea
                required
                minLength={10}
                rows={3}
                disabled={!membershipActive}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Material, dimensions, origin, and care details..."
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg disabled:bg-stone-100"
              />
              <button
                type="submit"
                disabled={!membershipActive || savingProduct}
                className="w-full py-2.5 px-4 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-40 inline-flex items-center justify-center gap-2 smooth-transition"
              >
                <Plus className="w-4 h-4" />
                {savingProduct ? 'Saving...' : editingId ? 'Update Listing' : 'Publish Product'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-900">Your Inventory</h2>
              <span className="text-xs text-stone-500 tabular-nums">{products.length} items</span>
            </div>
            {loading ? (
              <div className="p-6 text-sm text-stone-500">Loading inventory...</div>
            ) : products.length === 0 ? (
              <div className="p-10 text-center text-sm text-stone-500">
                No products uploaded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-3 px-4 font-medium">Product</th>
                      <th className="py-3 px-4 font-medium">SKU</th>
                      <th className="py-3 px-4 font-medium text-right">Price</th>
                      <th className="py-3 px-4 font-medium text-right">Stock</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-stone-50/60">
                        <td className="py-3 px-4 font-medium text-stone-900">{p.title}</td>
                        <td className="py-3 px-4 font-mono text-xs text-stone-600">{p.sku}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{formatInr(p.priceInr)}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{p.stock}</td>
                        <td className="py-3 px-4 capitalize text-xs">{p.status}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!membershipActive}
                            onClick={() => handleEditProduct(p)}
                            className="p-1.5 text-stone-500 hover:text-stone-900 disabled:opacity-30"
                            title="Edit"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!membershipActive}
                            onClick={() => handleDeleteProduct(p.id)}
                            className="p-1.5 text-stone-500 hover:text-red-600 disabled:opacity-30"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'orders' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-stone-200">
            <h2 className="text-lg font-semibold text-stone-900">Seller Order Queue</h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Only payment-verified orders with an active membership can be packed and shipped.
            </p>
          </div>
          {orders.length === 0 ? (
            <div className="p-10 text-center text-sm text-stone-500">No orders received yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Payment</th>
                    <th className="py-3 px-4 font-medium">Fulfillment</th>
                    <th className="py-3 px-4 font-medium text-right">Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {orders.map((ord) => {
                    const canFulfill =
                      membershipActive &&
                      ord.paymentStatus === 'verified' &&
                      !['delivered', 'cancelled', 'refunded'].includes(ord.orderStatus);
                    return (
                      <tr key={ord.id} className="hover:bg-stone-50/60">
                        <td className="py-3 px-4 font-mono text-xs">{ord.id}</td>
                        <td className="py-3 px-4">
                          <div>{ord.shippingName}</div>
                          <div className="text-xs text-stone-500">PIN {ord.shippingPincode}</div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-medium">
                          {formatInr(ord.totalAmountInr)}
                        </td>
                        <td className="py-3 px-4 capitalize text-xs">{ord.paymentStatus}</td>
                        <td className="py-3 px-4 capitalize text-xs">
                          {ord.orderStatus.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {canFulfill && ord.orderStatus === 'confirmed' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateOrderFulfillmentStatus(
                                  ord.id,
                                  firebaseUser.uid,
                                  'seller',
                                  'packed',
                                ).then(loadSellerData)
                              }
                              className="px-2.5 py-1 text-xs bg-stone-900 text-white rounded-md"
                            >
                              Mark Packed
                            </button>
                          )}
                          {canFulfill && ord.orderStatus === 'packed' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateOrderFulfillmentStatus(
                                  ord.id,
                                  firebaseUser.uid,
                                  'seller',
                                  'shipped',
                                ).then(loadSellerData)
                              }
                              className="px-2.5 py-1 text-xs bg-[#0F4C5C] text-white rounded-md"
                            >
                              Mark Shipped
                            </button>
                          )}
                          {canFulfill && ord.orderStatus === 'shipped' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateOrderFulfillmentStatus(
                                  ord.id,
                                  firebaseUser.uid,
                                  'seller',
                                  'delivered',
                                ).then(loadSellerData)
                              }
                              className="px-2.5 py-1 text-xs bg-emerald-700 text-white rounded-md"
                            >
                              Mark Delivered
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
      )}

      {tab === 'membership' && (
        <div className="space-y-6">
          <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-stone-900">
                  Choose Membership Payment Method (₹500 / 12 Months)
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Pay immediately with PhonePe / UPI QR (Admin UTR verification) or an authorized
                  gateway.
                </p>
              </div>
              {effectiveGateway !== 'direct_upi' && (
                <button
                  type="button"
                  onClick={handleMembershipCheckout}
                  className="px-4 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition whitespace-nowrap self-start sm:self-auto"
                >
                  {gatewayReady
                    ? 'Pay ₹500 via Cashfree'
                    : 'Create Pending Membership Request'}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 max-w-xl gap-2">
              {(
                [
                  { id: 'direct_upi', label: 'PhonePe / UPI QR', ready: directUpiReady },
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
                  className={`p-3 rounded-lg border text-left smooth-transition ${
                    effectiveGateway === gw.id
                      ? 'border-[#0F4C5C] bg-[#0F4C5C]/5'
                      : 'border-stone-200 bg-white'
                  }`}
                >
                  <div className="text-xs font-semibold text-stone-900">{gw.label}</div>
                  <div
                    className={`text-[11px] mt-0.5 ${
                      gw.ready ? 'text-emerald-700' : 'text-stone-500'
                    }`}
                  >
                    {gw.id === 'direct_upi' && gw.ready
                      ? 'Active (UTR Verify)'
                      : gw.ready
                        ? 'Server Ready'
                        : 'Not Configured'}
                  </div>
                </button>
              ))}
            </div>

            {effectiveGateway === 'direct_upi' && directUpiReady && (
              <DirectUpiPaymentCard
                upiConfig={upiConfig}
                amountInr={500}
                referenceId={membershipRef}
                note={`RojgarBazar Seller Membership (${sellerProfile.businessName})`}
                submitLabel="Submit Membership UTR"
                onSubmitUtr={handleDirectUpiMembershipSubmit}
              />
            )}
          </div>

          <PaymentGatewayNotice
            gatewayStatus={gatewayStatus}
            contextLabel="Seller ₹500 Membership"
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-stone-200">
                <h2 className="text-base font-semibold text-stone-900">Membership History</h2>
              </div>
              {memberships.length === 0 ? (
                <div className="p-8 text-center text-sm text-stone-500">
                  No membership transactions yet.
                </div>
              ) : (
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-2.5 px-4">ID</th>
                      <th className="py-2.5 px-4 text-right">Fee</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {memberships.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 px-4 font-mono text-xs">{m.id}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {formatInr(m.amountInr)}
                        </td>
                        <td className="py-2.5 px-4 capitalize text-xs">
                          {m.status.replace('_', ' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-stone-200">
                <h2 className="text-base font-semibold text-stone-900">Payment Gateway Ledger</h2>
              </div>
              {payments.length === 0 ? (
                <div className="p-8 text-center text-sm text-stone-500">
                  No gateway payment records yet.
                </div>
              ) : (
                <table className="w-full text-sm text-left">
                  <thead className="bg-stone-50 text-xs text-stone-500 border-b border-stone-200">
                    <tr>
                      <th className="py-2.5 px-4">Gateway Order</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {payments.map((pay) => (
                      <tr key={pay.id}>
                        <td className="py-2.5 px-4 font-mono text-xs">{pay.gatewayOrderId}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {formatInr(pay.amountInr)}
                        </td>
                        <td className="py-2.5 px-4 capitalize text-xs">{pay.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'profile' && (
        <form
          onSubmit={handleSaveBusinessProfile}
          className="bg-white border border-stone-200 rounded-xl p-6 max-w-xl space-y-4"
        >
          <h2 className="text-lg font-semibold text-stone-900">Business Details</h2>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Business Name</label>
            <input
              type="text"
              required
              value={bizName}
              onChange={(e) => setBizName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">City</label>
              <input
                type="text"
                required
                value={bizCity}
                onChange={(e) => setBizCity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">State</label>
              <input
                type="text"
                required
                value={bizState}
                onChange={(e) => setBizState(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">GSTIN</label>
            <input
              type="text"
              value={bizGstin}
              onChange={(e) => setBizGstin(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-stone-200 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
          >
            Save Profile
          </button>
        </form>
      )}
    </div>
  );
}
