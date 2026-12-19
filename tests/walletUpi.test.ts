import { describe, expect, it } from 'vitest';
import {
  buildUpiIntentUri,
  computeWalletCredit,
  computeWalletDebit,
  detectUpiProvider,
  isValidUpiUtr,
  isValidUpiVpa,
} from '../src/shared/businessRules';

describe('Wallet & UPI System Business Rules', () => {
  it('validates NPCI UPI VPA handles and detects PSP providers', () => {
    expect(isValidUpiVpa('ramesh.k@okaxis')).toBe(true);
    expect(isValidUpiVpa('9876543210@ybl')).toBe(true);
    expect(isValidUpiVpa('shop-01@paytm')).toBe(true);
    expect(isValidUpiVpa('invalid..name@upi')).toBe(false);
    expect(isValidUpiVpa('nohandle')).toBe(false);
    expect(isValidUpiVpa('a@b')).toBe(false);

    expect(detectUpiProvider('ramesh@okaxis')).toBe('Google Pay (Axis Bank)');
    expect(detectUpiProvider('9876543210@ybl')).toBe('PhonePe (Yes Bank)');
    expect(detectUpiProvider('yadavshyamveer2738@ibl')).toBe('PhonePe (ICICI Bank)');
    expect(detectUpiProvider('merchant@custombank')).toBe('NPCI UPI (@custombank)');
  });

  it('validates alphanumeric UPI UTR references strictly', () => {
    expect(isValidUpiUtr('435412345678')).toBe(true);
    expect(isValidUpiUtr('UTR20261219AB')).toBe(true);
    expect(isValidUpiUtr('1234')).toBe(false);
    expect(isValidUpiUtr('4354 1234 5678')).toBe(false);
  });

  it('builds valid NPCI upi://pay intent URIs with fixed INR amount', () => {
    const uri = buildUpiIntentUri({
      pa: 'yadavshyamveer2738@ibl',
      pn: 'RojgarBazar',
      am: 500,
      tn: 'Seller Membership',
      tr: 'RBMEM001',
    });
    expect(uri.startsWith('upi://pay?')).toBe(true);
    const params = new URLSearchParams(uri.slice('upi://pay?'.length));
    expect(params.get('pa')).toBe('yadavshyamveer2738@ibl');
    expect(params.get('am')).toBe('500.00');
    expect(params.get('cu')).toBe('INR');
    expect(params.get('tr')).toBe('RBMEM001');
  });

  it('updates wallet balances safely and blocks negative balances or non-positive amounts', () => {
    const start = {
      balanceInr: 0,
      pendingWithdrawalInr: 0,
      totalCreditedInr: 0,
      totalDebitedInr: 0,
    };
    const afterCredit = computeWalletCredit(start, 750.5);
    expect(afterCredit.balanceInr).toBe(750.5);
    expect(afterCredit.totalCreditedInr).toBe(750.5);

    const afterDebit = computeWalletDebit(afterCredit, 250.25);
    expect(afterDebit.balanceInr).toBe(500.25);
    expect(afterDebit.totalDebitedInr).toBe(250.25);

    expect(() => computeWalletDebit(afterDebit, 600)).toThrow('Insufficient wallet balance.');
    expect(() => computeWalletCredit(afterDebit, 0)).toThrow('Credit amount must be positive.');
  });
});
