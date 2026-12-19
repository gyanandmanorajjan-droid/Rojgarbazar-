import { describe, expect, it } from 'vitest';
import {
  calculateOrderCommission,
  computeMembershipWindow,
  evaluateReferralEligibility,
  generateAgentReferralCode,
  isSellerMembershipActive,
} from '../src/shared/businessRules';

describe('RojgarBazar Business Rules Engine', () => {
  it('computes 5% total commission split 2% agent and 3% platform for verified orders', () => {
    const res = calculateOrderCommission({
      orderAmountInr: 2000,
      hasAgent: true,
      paymentStatus: 'verified',
      orderStatus: 'confirmed',
      fraudFlagged: false,
    });
    expect(res.eligible).toBe(true);
    expect(res.totalRatePct).toBe(5);
    expect(res.agentRatePct).toBe(2);
    expect(res.platformRatePct).toBe(3);
    expect(res.agentCommissionInr).toBe(40);
    expect(res.platformCommissionInr).toBe(60);
    expect(res.totalCommissionInr).toBe(100);
    expect(res.status).toBe('eligible');
  });

  it('keeps platform 3% fee and 0% agent commission on direct non-agent orders', () => {
    const res = calculateOrderCommission({
      orderAmountInr: 1000,
      hasAgent: false,
      paymentStatus: 'verified',
      orderStatus: 'delivered',
      fraudFlagged: false,
    });
    expect(res.eligible).toBe(true);
    expect(res.agentCommissionInr).toBe(0);
    expect(res.platformCommissionInr).toBe(30);
    expect(res.totalCommissionInr).toBe(30);
  });

  it('never awards commission on unverified orders', () => {
    const res = calculateOrderCommission({
      orderAmountInr: 1500,
      hasAgent: true,
      paymentStatus: 'pending',
      orderStatus: 'pending_payment',
      fraudFlagged: false,
    });
    expect(res.eligible).toBe(false);
    expect(res.totalCommissionInr).toBe(0);
    expect(res.status).toBe('pending_verification');
  });

  it('reverses commission on cancelled, refunded, or fraudulent orders', () => {
    const cancelled = calculateOrderCommission({
      orderAmountInr: 1500,
      hasAgent: true,
      paymentStatus: 'verified',
      orderStatus: 'cancelled',
      fraudFlagged: false,
    });
    expect(cancelled.eligible).toBe(false);
    expect(cancelled.status).toBe('reversed');
    expect(cancelled.totalCommissionInr).toBe(0);

    const refunded = calculateOrderCommission({
      orderAmountInr: 1500,
      hasAgent: true,
      paymentStatus: 'refunded',
      orderStatus: 'refunded',
      fraudFlagged: false,
    });
    expect(refunded.status).toBe('reversed');
    expect(refunded.agentCommissionInr).toBe(0);

    const fraud = calculateOrderCommission({
      orderAmountInr: 5000,
      hasAgent: true,
      paymentStatus: 'verified',
      orderStatus: 'confirmed',
      fraudFlagged: true,
    });
    expect(fraud.status).toBe('reversed');
    expect(fraud.totalCommissionInr).toBe(0);
  });

  it('enforces 12-month seller membership validity and blocks expired sellers', () => {
    const now = new Date('2026-01-15T00:00:00.000Z').getTime();
    const { startsAt, endsAt } = computeMembershipWindow(null, now, 12);
    expect(startsAt.getTime()).toBe(now);
    expect(endsAt.getFullYear()).toBe(2027);

    expect(
      isSellerMembershipActive(
        { membershipStatus: 'active', membershipExpiresAt: endsAt },
        now + 1000,
      ),
    ).toBe(true);

    expect(
      isSellerMembershipActive(
        { membershipStatus: 'active', membershipExpiresAt: endsAt },
        endsAt.getTime() + 1000,
      ),
    ).toBe(false);

    expect(
      isSellerMembershipActive(
        { membershipStatus: 'expired', membershipExpiresAt: endsAt },
        now,
      ),
    ).toBe(false);
  });

  it('evaluates ₹500 referral bonus split (₹250 + ₹250) with configurable eligibility and delay', () => {
    const tooLow = evaluateReferralEligibility({
      verifiedOrderCount: 1,
      verifiedOrderVolumeInr: 300,
      daysSinceFirstVerifiedSale: 20,
      fraudFlagged: false,
    });
    expect(tooLow.eligible).toBe(false);

    const inHolding = evaluateReferralEligibility({
      verifiedOrderCount: 2,
      verifiedOrderVolumeInr: 1200,
      daysSinceFirstVerifiedSale: 5,
      fraudFlagged: false,
    });
    expect(inHolding.eligible).toBe(false);

    const eligible = evaluateReferralEligibility({
      verifiedOrderCount: 2,
      verifiedOrderVolumeInr: 1200,
      daysSinceFirstVerifiedSale: 14,
      fraudFlagged: false,
    });
    expect(eligible.eligible).toBe(true);
    expect(eligible.bonusTotalInr).toBe(500);
    expect(eligible.referrerShareInr).toBe(250);
    expect(eligible.newAgentShareInr).toBe(250);
  });

  it('generates valid uppercase agent referral codes', () => {
    const code = generateAgentReferralCode('Aarav Sharma', 'uid12345');
    expect(code).toMatch(/^RB-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  });
});
