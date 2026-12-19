import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { registerUserProfile } from '../lib/firestoreService';

interface AuthOnboardingModalProps {
  open: boolean;
  onClose: () => void;
  defaultRole?: 'customer' | 'seller' | 'agent';
}

export function AuthOnboardingModal({
  open,
  onClose,
  defaultRole = 'customer',
}: AuthOnboardingModalProps) {
  const { firebaseUser, userProfile, signInWithGoogle, refreshProfiles } = useAuth();
  const [role, setRole] = useState<'customer' | 'seller' | 'agent'>(defaultRole);
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [gstin, setGstin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const user = await signInWithGoogle();
      if (user?.displayName && !displayName) {
        setDisplayName(user.displayName);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);

    if (displayName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (role === 'seller' && (businessName.trim().length < 2 || city.trim().length < 2 || stateName.trim().length < 2)) {
      setError('Sellers must provide Business Name, City, and State.');
      return;
    }

    setSubmitting(true);
    try {
      await registerUserProfile({
        uid: firebaseUser.uid,
        displayName,
        email: firebaseUser.email || '',
        phone,
        role,
        referredByAgentCode: referralCode,
        businessName,
        city,
        state: stateName,
        gstin,
      });
      await refreshProfiles();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full p-6 md:p-8 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-stone-900">
              {firebaseUser && !userProfile ? 'Complete Account Registration' : 'Sign In to RojgarBazar'}
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              Authenticated via Firebase Auth with verified email security.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-stone-500 hover:text-stone-900 rounded-lg smooth-transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
            {error}
          </div>
        )}

        {!firebaseUser ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-stone-600 leading-relaxed">
              Sign in with a verified Google account to register as a Customer, Seller, or Sales
              Agent, or to access the Admin console.
            </p>
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-4 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 smooth-transition"
            >
              {submitting ? 'Connecting...' : 'Continue with Google'}
            </button>
          </div>
        ) : userProfile ? (
          <div className="mt-6 space-y-4">
            <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 text-sm space-y-1">
              <p className="font-medium text-stone-900">{userProfile.displayName}</p>
              <p className="text-stone-600">{userProfile.email}</p>
              <p className="text-stone-500 capitalize">Role: {userProfile.role}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-4 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition"
            >
              Continue to Marketplace
            </button>
          </div>
        ) : (
          <form onSubmit={handleRegister} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-2">
                Select Account Type
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'customer', label: 'Customer', note: 'Free' },
                    { id: 'seller', label: 'Seller', note: '₹500 / yr' },
                    { id: 'agent', label: 'Agent', note: 'Free · 2%' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRole(item.id)}
                    className={`p-3 rounded-lg border text-left smooth-transition ${
                      role === item.id
                        ? 'border-[#0F4C5C] bg-[#0F4C5C]/5 text-stone-900'
                        : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'
                    }`}
                  >
                    <div className="text-sm font-semibold">{item.label}</div>
                    <div className="text-xs text-stone-500 mt-0.5 tabular-nums">{item.note}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={firebaseUser.displayName || 'Your full name'}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Mobile Number (Optional)
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                />
              </div>
            </div>

            {role === 'seller' && (
              <div className="space-y-4 pt-2 border-t border-stone-200">
                <p className="text-xs text-stone-600">
                  Seller accounts require a verified ₹500 annual membership payment (valid 12
                  months) before uploading products or accepting orders.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      Registered Business / Studio Name
                    </label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g., Kashi Loom Collective"
                      className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">City</label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Varanasi"
                      className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">State</label>
                    <input
                      type="text"
                      required
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      placeholder="Uttar Pradesh"
                      className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-stone-700 mb-1">
                      GSTIN (Optional)
                    </label>
                    <input
                      type="text"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value)}
                      placeholder="22AAAAA0000A1Z5"
                      className="w-full px-3 py-2 text-sm font-mono uppercase border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </div>
                </div>
              </div>
            )}

            {role === 'agent' && (
              <div className="space-y-3 pt-2 border-t border-stone-200">
                <p className="text-xs text-stone-600">
                  Agent registration is free. You will receive a unique referral ID and earn 2% on
                  verified eligible orders. If another agent referred you, enter their referral code
                  for the ₹500 split bonus (₹250 + ₹250) upon eligibility.
                </p>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Referring Agent Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="RB-XXXX-YYYY"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-[#0F4C5C] text-white text-sm font-medium rounded-lg hover:bg-[#0B3B47] disabled:opacity-50 smooth-transition"
            >
              {submitting ? 'Creating Account...' : 'Complete Registration'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
