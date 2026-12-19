import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthOnboardingModal } from './components/AuthOnboardingModal';
import { MarketplaceView, type CartEntry } from './components/MarketplaceView';
import { CartDrawer } from './components/CartDrawer';
import { CustomerOrdersView } from './components/CustomerOrdersView';
import { SellerDashboardView } from './components/SellerDashboardView';
import { AgentDashboardView } from './components/AgentDashboardView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { WalletView } from './components/WalletView';
import type { Product } from './shared/types';

type ActiveRoute = 'marketplace' | 'seller' | 'agent' | 'orders' | 'wallet' | 'admin';

function MarketplaceShell() {
  const { authReady, firebaseUser, userProfile, isAdmin, signOutUser } = useAuth();
  const [route, setRoute] = useState<ActiveRoute>('marketplace');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultRole, setAuthDefaultRole] = useState<'customer' | 'seller' | 'agent'>(
    'customer',
  );
  const [cartOpen, setCartOpen] = useState(false);
  const [cartItems, setCartItems] = useState<CartEntry[]>([]);

  // Prompt registration automatically if user signed in via Google but has not created their role profile yet
  useEffect(() => {
    if (authReady && firebaseUser && !userProfile) {
      setAuthModalOpen(true);
    }
  }, [authReady, firebaseUser, userProfile]);

  const handleOpenAuth = (defaultRole: 'customer' | 'seller' | 'agent' = 'customer') => {
    setAuthDefaultRole(defaultRole);
    setAuthModalOpen(true);
  };

  const handleAddToCart = (product: Product, qty: number) => {
    setCartItems((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, quantity: Math.min(product.stock, i.quantity + qty) }
            : i,
        );
      }
      return [...prev, { product, quantity: Math.min(product.stock, qty) }];
    });
    setCartOpen(true);
  };

  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7F4] text-[#14171A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element Brand Zone */}
          <button
            type="button"
            onClick={() => setRoute('marketplace')}
            className="text-xl font-bold tracking-tight text-stone-900 font-display whitespace-nowrap shrink-0"
          >
            RojgarBazar
          </button>

          {/* Zone 2: 4-5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
            <button
              type="button"
              onClick={() => setRoute('marketplace')}
              className={`whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition ${
                route === 'marketplace' ? 'text-stone-900 underline underline-offset-4' : ''
              }`}
            >
              Marketplace
            </button>
            <button
              type="button"
              onClick={() => setRoute('seller')}
              className={`whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition ${
                route === 'seller' ? 'text-stone-900 underline underline-offset-4' : ''
              }`}
            >
              Seller Portal
            </button>
            <button
              type="button"
              onClick={() => setRoute('agent')}
              className={`whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition ${
                route === 'agent' ? 'text-stone-900 underline underline-offset-4' : ''
              }`}
            >
              Agent Network
            </button>
            <button
              type="button"
              onClick={() => setRoute('orders')}
              className={`whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition ${
                route === 'orders' ? 'text-stone-900 underline underline-offset-4' : ''
              }`}
            >
              Orders
            </button>
            <button
              type="button"
              onClick={() => setRoute('wallet')}
              className={`whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition ${
                route === 'wallet' ? 'text-stone-900 underline underline-offset-4' : ''
              }`}
            >
              Wallet & UPI
            </button>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setRoute('admin')}
                className={`whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition ${
                  route === 'admin' ? 'text-stone-900 underline underline-offset-4' : ''
                }`}
              >
                Admin
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="whitespace-nowrap shrink-0 hover:text-stone-900 smooth-transition tabular-nums"
              >
                Bag ({cartCount})
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => (userProfile ? void signOutUser() : handleOpenAuth())}
                className="px-4 py-2 text-xs font-medium bg-stone-900 text-white rounded-lg hover:bg-stone-800 whitespace-nowrap shrink-0 smooth-transition"
              >
                {userProfile ? `Sign Out (${userProfile.displayName.split(' ')[0]})` : 'Finish Setup'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenAuth('customer')}
                className="px-4 py-2 text-xs font-medium bg-[#0F4C5C] text-white rounded-lg hover:bg-[#0B3B47] whitespace-nowrap shrink-0 smooth-transition"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation row */}
        <div className="md:hidden border-t border-stone-100 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium text-stone-600">
          <button
            type="button"
            onClick={() => setRoute('marketplace')}
            className="whitespace-nowrap shrink-0"
          >
            Marketplace
          </button>
          <button
            type="button"
            onClick={() => setRoute('seller')}
            className="whitespace-nowrap shrink-0"
          >
            Sell
          </button>
          <button
            type="button"
            onClick={() => setRoute('agent')}
            className="whitespace-nowrap shrink-0"
          >
            Agents
          </button>
          <button
            type="button"
            onClick={() => setRoute('orders')}
            className="whitespace-nowrap shrink-0"
          >
            Orders
          </button>
          <button
            type="button"
            onClick={() => setRoute('wallet')}
            className="whitespace-nowrap shrink-0"
          >
            Wallet
          </button>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="whitespace-nowrap shrink-0 tabular-nums"
          >
            Bag ({cartCount})
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setRoute('admin')}
              className="whitespace-nowrap shrink-0"
            >
              Admin
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 md:py-10">
        {route === 'marketplace' && (
          <MarketplaceView
            onAddToCart={handleAddToCart}
            onNavigateSeller={() => setRoute('seller')}
          />
        )}
        {route === 'seller' && (
          <SellerDashboardView onRequireSignIn={(role) => handleOpenAuth(role)} />
        )}
        {route === 'agent' && (
          <AgentDashboardView onRequireSignIn={(role) => handleOpenAuth(role)} />
        )}
        {route === 'orders' && <CustomerOrdersView onRequireSignIn={() => handleOpenAuth()} />}
        {route === 'wallet' && <WalletView onRequireSignIn={() => handleOpenAuth()} />}
        {route === 'admin' && <AdminDashboardView onRequireSignIn={() => handleOpenAuth()} />}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-stone-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-500">
          <div>RojgarBazar Marketplace · Verified Sellers & Field Agent Network</div>
          <div className="flex items-center gap-5">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="hover:text-stone-900 tabular-nums"
              >
                Shopping Bag ({cartCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setRoute('seller')}
              className="hover:text-stone-900"
            >
              Seller Membership (₹500/yr)
            </button>
            <button
              type="button"
              onClick={() => setRoute('agent')}
              className="hover:text-stone-900"
            >
              Agent Program (2%)
            </button>
          </div>
        </div>
      </footer>

      <AuthOnboardingModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        defaultRole={authDefaultRole}
      />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cartItems}
        onUpdateQty={(productId, qty) =>
          setCartItems((prev) =>
            prev.map((i) => (i.product.id === productId ? { ...i, quantity: qty } : i)),
          )
        }
        onRemoveItem={(productId) =>
          setCartItems((prev) => prev.filter((i) => i.product.id !== productId))
        }
        onClearCart={() => setCartItems([])}
        onRequireSignIn={() => {
          setCartOpen(false);
          handleOpenAuth('customer');
        }}
        onOrderCreated={() => {
          setCartOpen(false);
          setRoute('orders');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MarketplaceShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
