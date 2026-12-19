import React, { useEffect, useMemo, useState } from 'react';
import { Package, Search, ShoppingBag, X } from 'lucide-react';
import { listActiveProducts } from '../lib/firestoreService';
import { formatInr } from '../shared/businessRules';
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../shared/types';

export interface CartEntry {
  product: Product;
  quantity: number;
}

const CATEGORY_IMAGE_MAP: Record<ProductCategory, string> = {
  'Handloom & Textiles': '/src/assets/images/category_handloom_textiles_1797525046577.jpg',
  'Brass & Metalwork': '/src/assets/images/category_brass_craft_1797525045547.jpg',
  'Spices & Tea': '/src/assets/images/category_organic_spices_1797525048039.jpg',
  'Leather & Craft': '/src/assets/images/category_leather_goods_1797525047458.jpg',
  'Home & Ceramics': '/src/assets/images/hero_rojgarbazar_market_1797525044304.jpg',
};

function ProductImage({
  src,
  alt,
  category,
}: {
  src?: string;
  alt: string;
  category: ProductCategory;
}) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = !failed ? src || CATEGORY_IMAGE_MAP[category] : null;

  if (!resolvedSrc) {
    return (
      <div className="w-full h-full bg-stone-100 flex flex-col items-center justify-center p-6 text-center">
        <Package className="w-8 h-8 text-stone-400" />
        <span className="mt-2 text-xs text-stone-500">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
}

export function MarketplaceView({
  onAddToCart,
  onNavigateSeller,
}: {
  onAddToCart: (product: Product, qty: number) => void;
  onNavigateSeller: () => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'All'>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [detailQty, setDetailQty] = useState(1);

  const loadCatalog = async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listActiveProducts();
      setProducts(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load marketplace catalog.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = products.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.sellerName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.priceInr - b.priceInr);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.priceInr - a.priceInr);
    }
    return list;
  }, [products, searchTerm, selectedCategory, sortBy]);

  return (
    <div className="space-y-12">
      {/* Section 1: Storefront Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 bg-white border border-stone-200 rounded-xl p-8 md:p-10 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-stone-500">
              Verified Indian Makers · Direct Commerce · Field Agent Network
            </p>
            <h1 className="mt-4 text-3xl md:text-5xl font-bold tracking-tight text-stone-900 leading-[1.1] [text-wrap:balance]">
              Direct trade with verified Indian producers and field agents.
            </h1>
            <p className="mt-5 text-base text-stone-600 leading-relaxed max-w-xl">
              RojgarBazar connects active, membership-verified Indian sellers and regional field
              agents directly with buyers—backed by server-verified payments and transparent
              commission accounting.
            </p>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <a
              href="#catalog"
              className="px-5 py-2.5 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition whitespace-nowrap shrink-0"
            >
              Browse Catalog
            </a>
            <button
              type="button"
              onClick={onNavigateSeller}
              className="px-5 py-2.5 border border-stone-300 bg-white text-stone-800 text-sm font-medium rounded-lg hover:border-stone-400 smooth-transition whitespace-nowrap shrink-0"
            >
              Register as Seller
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-xl overflow-hidden border border-stone-200 bg-stone-100 min-h-[280px]">
          <img
            src="/src/assets/images/hero_rojgarbazar_market_1797525044304.jpg"
            alt="RojgarBazar sunlit Indian artisan showroom featuring handloom textiles and hammered brassware"
            referrerPolicy="no-referrer"
            className="w-full h-full lg:h-full object-cover"
          />
        </div>
      </section>

      {/* Full-width 4-column Marketplace Rules Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-stone-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs text-stone-500">Seller Membership</div>
          <div className="mt-1 text-lg font-semibold text-stone-900 tabular-nums">
            ₹500 / 12 Months
          </div>
          <div className="mt-1 text-xs text-stone-600">
            Mandatory annual verification for listings
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Eligible Sale Commission</div>
          <div className="mt-1 text-lg font-semibold text-stone-900 tabular-nums">
            5% Total Split
          </div>
          <div className="mt-1 text-xs text-stone-600">
            2% verified Agent · 3% Platform fee
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Agent Referral Bonus</div>
          <div className="mt-1 text-lg font-semibold text-stone-900 tabular-nums">
            ₹500 Split Bonus
          </div>
          <div className="mt-1 text-xs text-stone-600">
            ₹250 referring agent · ₹250 new agent
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-stone-500">Payment Verification</div>
          <div className="mt-1 text-lg font-semibold text-stone-900">
            Server & Webhook Verified
          </div>
          <div className="mt-1 text-xs text-stone-600">
            Auto-reversed on cancel or refund
          </div>
        </div>
      </section>

      {/* Section 2: Curated Departments */}
      <section className="space-y-5">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-2xl font-semibold text-stone-900">Marketplace Departments</h2>
          {selectedCategory !== 'All' && (
            <button
              type="button"
              onClick={() => setSelectedCategory('All')}
              className="text-sm font-medium text-[#0F4C5C] hover:underline whitespace-nowrap shrink-0"
            >
              Show All Departments
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {(
            [
              'Handloom & Textiles',
              'Brass & Metalwork',
              'Spices & Tea',
              'Leather & Craft',
            ] as ProductCategory[]
          ).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`group text-left bg-white border rounded-xl overflow-hidden smooth-transition hover:-translate-y-0.5 ${
                selectedCategory === cat ? 'border-[#0F4C5C] ring-1 ring-[#0F4C5C]' : 'border-stone-200'
              }`}
            >
              <div className="aspect-[4/3] bg-stone-100 overflow-hidden">
                <img
                  src={CATEGORY_IMAGE_MAP[cat]}
                  alt={cat}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.02] smooth-transition"
                />
              </div>
              <div className="p-4">
                <div className="text-sm font-semibold text-stone-900">{cat}</div>
                <div className="mt-0.5 text-xs text-stone-500">Filter verified listings</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section 3: Live Catalog */}
      <section id="catalog" className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <h2 className="text-2xl font-semibold text-stone-900">Active Marketplace Catalog</h2>
            <p className="mt-1 text-sm text-stone-600 tabular-nums">
              {filteredProducts.length} active listing{filteredProducts.length === 1 ? '' : 's'} from
              membership-verified sellers
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search products, sellers, SKU..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'price_asc' | 'price_desc')}
              aria-label="Sort products"
              className="px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
            >
              <option value="newest">Newest First</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(['All', ...PRODUCT_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 smooth-transition ${
                selectedCategory === cat
                  ? 'bg-[#0F4C5C] text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:border-stone-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="bg-white border border-stone-200 rounded-xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-stone-200" />
                <div className="p-5 space-y-3">
                  <div className="h-3 bg-stone-200 rounded w-1/2" />
                  <div className="h-5 bg-stone-200 rounded w-3/4" />
                  <div className="h-4 bg-stone-200 rounded w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-6 bg-white border border-red-200 rounded-xl text-sm text-red-800 space-y-3">
            <p>{error}</p>
            <button
              type="button"
              onClick={loadCatalog}
              className="px-4 py-2 bg-stone-900 text-white text-xs font-medium rounded-lg"
            >
              Retry
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-3">
            <Package className="w-8 h-8 text-stone-400 mx-auto" />
            <h3 className="text-lg font-semibold text-stone-900">No active products listed yet</h3>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              {searchTerm || selectedCategory !== 'All'
                ? 'No listings matched your current search or department filter.'
                : 'This production Firestore catalog contains only real seller inventory. Verified active-membership sellers can upload products from the Seller Portal.'}
            </p>
            <div className="pt-2 flex justify-center gap-3">
              {(searchTerm || selectedCategory !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSelectedCategory('All');
                  }}
                  className="px-4 py-2 border border-stone-300 text-stone-800 text-xs font-medium rounded-lg"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={onNavigateSeller}
                className="px-4 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
              >
                Open Seller Portal
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredProducts.map((product) => (
              <div
                key={product.id}
                className="bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col hover:-translate-y-0.5 smooth-transition"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProduct(product);
                    setDetailQty(1);
                  }}
                  className="aspect-[4/3] bg-stone-100 overflow-hidden text-left"
                >
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.title}
                    category={product.category}
                  />
                </button>
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-stone-500 truncate">
                      {product.category} · {product.sellerName}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(product);
                        setDetailQty(1);
                      }}
                      className="mt-1.5 text-base font-semibold text-stone-900 hover:text-[#0F4C5C] text-left line-clamp-2"
                    >
                      {product.title}
                    </button>
                  </div>
                  <div className="mt-4 pt-4 border-t border-stone-100 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-base font-semibold text-stone-900 tabular-nums">
                        {formatInr(product.priceInr)}
                      </div>
                      <div className="text-xs text-stone-500 tabular-nums">
                        {product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={product.stock <= 0}
                      onClick={() => onAddToCart(product, 1)}
                      className="px-3.5 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 smooth-transition"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      Add to Bag
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Product Detail Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-xl max-w-3xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-2">
            <div className="aspect-[4/3] md:aspect-auto bg-stone-100">
              <ProductImage
                src={selectedProduct.imageUrl}
                alt={selectedProduct.title}
                category={selectedProduct.category}
              />
            </div>
            <div className="p-6 md:p-8 flex flex-col justify-between space-y-6">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs text-stone-500">
                    {selectedProduct.category} · SKU {selectedProduct.sku}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(null)}
                    aria-label="Close product details"
                    className="p-1 text-stone-400 hover:text-stone-900"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <h3 className="mt-2 text-2xl font-semibold text-stone-900">
                  {selectedProduct.title}
                </h3>
                <div className="mt-1 text-sm text-stone-600">
                  Sold by {selectedProduct.sellerName}
                </div>
                <div className="mt-4 text-2xl font-bold text-stone-900 tabular-nums">
                  {formatInr(selectedProduct.priceInr)}
                </div>
                <p className="mt-4 text-sm text-stone-600 leading-relaxed">
                  {selectedProduct.description}
                </p>
              </div>
              <div className="pt-4 border-t border-stone-200 space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-stone-600">Quantity</span>
                  <div className="flex items-center border border-stone-200 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                      className="px-3 py-1.5 text-stone-700 hover:bg-stone-50"
                    >
                      -
                    </button>
                    <span className="px-3 py-1.5 font-mono text-sm tabular-nums">{detailQty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDetailQty((q) => Math.min(Math.max(1, selectedProduct.stock), q + 1))
                      }
                      className="px-3 py-1.5 text-stone-700 hover:bg-stone-50"
                    >
                      +
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={selectedProduct.stock <= 0}
                  onClick={() => {
                    onAddToCart(selectedProduct, detailQty);
                    setSelectedProduct(null);
                  }}
                  className="w-full py-2.5 px-4 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-40 smooth-transition"
                >
                  {selectedProduct.stock > 0 ? 'Add to Shopping Bag' : 'Out of Stock'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
