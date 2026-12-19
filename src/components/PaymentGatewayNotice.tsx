import { Info } from 'lucide-react';
import type { GatewayStatus } from '../shared/types';

export function PaymentGatewayNotice({
  gatewayStatus,
  contextLabel,
}: {
  gatewayStatus: GatewayStatus | null;
  contextLabel: string;
}) {
  if (gatewayStatus?.configured) {
    return null;
  }

  const cfMissing = gatewayStatus?.providers?.cashfree?.missingEnvVars || [
    'CASHFREE_APP_ID',
    'CASHFREE_SECRET_KEY',
    'CASHFREE_WEBHOOK_SECRET',
  ];

  return (
    <div className="border border-stone-200 bg-stone-50 rounded-xl p-4 text-stone-900">
      <div className="flex items-start gap-3">
        <Info className="w-4 h-4 text-[#0F4C5C] shrink-0 mt-0.5" />
        <div className="space-y-1.5 text-xs">
          <p className="font-semibold text-stone-900">
            Direct PhonePe / UPI QR Active · Cashfree Needs Secrets ({contextLabel})
          </p>
          <p className="text-stone-600 leading-relaxed">
            You can accept real payments immediately via <strong>Direct PhonePe / UPI QR</strong>{' '}
            with Admin UTR verification (no fake confirmations). Instant automated webhook capture
            requires Cashfree Payments server secrets.
          </p>
          <div className="pt-0.5 text-[11px] font-mono text-stone-500">
            <p>Cashfree missing: {cfMissing.join(', ')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
