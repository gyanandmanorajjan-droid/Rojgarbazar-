import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { buildUpiIntentUri, formatInr, isValidUpiUtr } from '../shared/businessRules';
import type { UpiConfigStatus } from '../shared/types';

export function DirectUpiPaymentCard({
  upiConfig,
  amountInr,
  referenceId,
  note,
  disabled = false,
  compact = false,
  submitLabel = 'Submit UTR for Verification',
  onSubmitUtr,
}: {
  upiConfig: UpiConfigStatus | null;
  amountInr: number;
  referenceId: string;
  note: string;
  disabled?: boolean;
  compact?: boolean;
  submitLabel?: string;
  onSubmitUtr?: (utr: string, transactionRef: string) => Promise<void>;
}) {
  const [viewMode, setViewMode] = useState<'dynamic' | 'official'>('dynamic');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [utrInput, setUtrInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const vpa = upiConfig?.merchantUpiVpa || '';
  const merchantName = upiConfig?.merchantUpiName || 'RojgarBazar';
  const bankLabel = upiConfig?.bankLabel;
  const officialQrPath = upiConfig?.qrImagePath;
  const hasAmount = Number.isFinite(amountInr) && amountInr >= 1;

  const safeRef = useMemo(
    () => referenceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35) || 'RBDIRECTUPI',
    [referenceId],
  );

  const intentUri = useMemo(() => {
    if (!vpa || !hasAmount) return '';
    try {
      return buildUpiIntentUri({
        pa: vpa,
        pn: merchantName,
        am: amountInr,
        tn: note,
        tr: safeRef,
      });
    } catch {
      return '';
    }
  }, [vpa, merchantName, amountInr, note, safeRef, hasAmount]);

  useEffect(() => {
    let active = true;
    if (!intentUri) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(intentUri, {
      width: compact ? 168 : 204,
      margin: 1,
      color: { dark: '#14171A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [intentUri, compact]);

  if (!upiConfig?.configured || !vpa) {
    return (
      <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900">
        Direct UPI collection is not configured on the server.
      </div>
    );
  }

  const handleCopyVpa = async () => {
    try {
      await navigator.clipboard.writeText(vpa);
      setCopiedVpa(true);
      setTimeout(() => setCopiedVpa(false), 1800);
    } catch {
      setLocalError('Unable to copy UPI ID. Please select and copy it manually.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitUtr) return;
    setLocalError(null);
    const cleaned = utrInput.trim().toUpperCase();
    if (!isValidUpiUtr(cleaned)) {
      setLocalError('Enter a valid 8–35 character alphanumeric UTR / UPI Reference ID.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitUtr(cleaned, safeRef);
      setUtrInput('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to submit UTR reference.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="border border-stone-200 bg-[#F8F7F4] rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium text-stone-500">
            Direct PhonePe / UPI Payment
            {bankLabel ? ` · ${bankLabel}` : ''}
          </div>
          <div className="mt-0.5 text-sm font-semibold text-stone-900">
            Pay {hasAmount ? formatInr(amountInr) : '₹—'} to {merchantName}
          </div>
        </div>
        {officialQrPath && (
          <div className="inline-flex border border-stone-200 bg-white rounded-lg p-0.5 text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('dynamic')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap smooth-transition ${
                viewMode === 'dynamic'
                  ? 'bg-[#0F4C5C] text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Amount QR
            </button>
            <button
              type="button"
              onClick={() => setViewMode('official')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap smooth-transition ${
                viewMode === 'official'
                  ? 'bg-[#0F4C5C] text-white'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Official PhonePe QR
            </button>
          </div>
        )}
      </div>

      <div className={`flex flex-col ${compact ? 'items-center' : 'sm:flex-row items-center sm:items-start'} gap-4`}>
        <div className="bg-white border border-stone-200 rounded-xl p-2 shrink-0 flex flex-col items-center">
          {viewMode === 'official' && officialQrPath ? (
            <img
              src={officialQrPath}
              alt={`Official PhonePe UPI QR for ${vpa}`}
              className={`${compact ? 'w-[190px] max-h-[360px]' : 'w-[220px] max-h-[420px]'} object-contain rounded-lg bg-[#0B0B0D]`}
            />
          ) : qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`UPI QR code for ${hasAmount ? formatInr(amountInr) : 'payment'} to ${vpa}`}
              width={compact ? 168 : 204}
              height={compact ? 168 : 204}
              className="rounded-md"
            />
          ) : (
            <div
              className={`${compact ? 'w-[168px] h-[168px]' : 'w-[204px] h-[204px]'} flex flex-col items-center justify-center text-xs text-stone-400 gap-1.5`}
            >
              <QrCode className="w-6 h-6 text-stone-300" />
              <span>{hasAmount ? 'Generating QR...' : 'Enter valid amount'}</span>
            </div>
          )}
          <div className="mt-2 text-[10px] text-stone-500 text-center">
            PhonePe · GPay · Paytm · BHIM
          </div>
        </div>

        <div className="flex-1 min-w-0 w-full space-y-3">
          <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-1.5">
            <div className="text-[11px] text-stone-500">Receiving UPI ID (VPA)</div>
            <div className="flex items-center justify-between gap-2">
              <code className="text-xs font-mono font-semibold text-stone-900 break-all">
                {vpa}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyVpa()}
                className="px-2.5 py-1 border border-stone-200 rounded-md text-[11px] font-medium text-stone-700 hover:border-stone-300 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
              >
                {copiedVpa ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                {copiedVpa ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="text-[11px] font-mono text-stone-500">Ref: {safeRef}</div>
          </div>

          {intentUri && (
            <a
              href={intentUri}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F4C5C] text-white text-xs font-medium rounded-lg hover:bg-[#0B3B47] smooth-transition whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Open in UPI App ({formatInr(amountInr)})
            </a>
          )}

          <div className="flex items-start gap-2 text-[11px] text-stone-600 leading-relaxed">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0F4C5C] shrink-0 mt-0.5" />
            <span>
              Do not enter any UPI PIN here. Every direct transfer stays{' '}
              <strong className="text-stone-900">Pending Verification</strong> until Admin confirms
              receipt{bankLabel ? ` in ${bankLabel}` : ''}.
            </span>
          </div>
        </div>
      </div>

      {onSubmitUtr && (
        <form onSubmit={handleSubmit} className="pt-3 border-t border-stone-200 space-y-2.5">
          <label className="block text-xs font-medium text-stone-700">
            After paying, enter your 12-digit UTR / UPI Transaction Reference
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              minLength={8}
              maxLength={35}
              disabled={disabled || submitting}
              value={utrInput}
              onChange={(e) => setUtrInput(e.target.value)}
              placeholder="e.g. 435412345678"
              className="flex-1 px-3 py-2 text-xs font-mono uppercase bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-[#0F4C5C] disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={disabled || submitting || !hasAmount}
              className="px-4 py-2 bg-stone-900 text-white text-xs font-medium rounded-lg hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Submitting...' : submitLabel}
            </button>
          </div>
          {localError && <p className="text-xs text-red-700">{localError}</p>}
        </form>
      )}
    </div>
  );
}
