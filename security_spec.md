# RojgarBazar Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths in Cloud Firestore are denied for read and write.
2. **Email Verification**: Every authenticated write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Anti-Privilege-Escalation**: Users registering their own `/users/{userId}` document may only choose `role in ['customer', 'seller', 'agent']` and may never assign `role == 'admin'` or modify `role`/`status` on update.
4. **Seller Membership Gating**: Sellers start in `membershipStatus == 'pending_payment'` and cannot self-activate to `'active'`. Expired or pending sellers cannot create, update, or delete `/products/{productId}`, and customers cannot place new `/orders/{orderId}` against inactive sellers.
5. **Payment & Commission Integrity**: Clients cannot mark `/payments/{paymentId}` as `'verified'`, cannot activate `/memberships/{membershipId}`, and cannot create or modify `/commissions/{commissionId}` or `/referrals/{referralId}` directly. Only verified Admin / server settlement workflows may transition those states.
6. **PII & Financial Isolation**: `/users/{userId}`, `/sellers/{sellerId}`, `/agents/{agentId}`, `/payments/{paymentId}`, and `/memberships/{membershipId}` restrict `get` and `list` exclusively to the owning user (`uid == request.auth.uid`) or `isAdmin()`.
7. **Temporal & Relational Immutability**: All `createdAt` and `updatedAt` timestamps must match `request.time`; `uid`, `sellerId`, `customerId`, `idempotencyKey`, and `createdAt` are immutable after creation.
8. **Immutable Audit Trail**: `/auditLogs/{logId}` is strictly append-only (`update` and `delete` denied even for admins).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation**: Creating `/users/attackerUid` with `{ role: 'admin' }`. -> `PERMISSION_DENIED`
2. **Role Tampering on Update**: Updating `/users/userUid` with `{ role: 'admin', status: 'active' }`. -> `PERMISSION_DENIED`
3. **Free Seller Membership Activation**: Creating `/sellers/sellerUid` with `{ membershipStatus: 'active' }` or updating `membershipStatus` to `'active'`. -> `PERMISSION_DENIED`
4. **Expired Seller Product Upload**: Creating `/products/prod1` when `/sellers/sellerUid.membershipStatus != 'active'`. -> `PERMISSION_DENIED`
5. **Client Payment Spoofing**: Creating `/payments/pay1` with `{ status: 'verified' }` or updating `status` from `'created'` to `'verified'`. -> `PERMISSION_DENIED`
6. **Self-Commission Minting**: Creating `/commissions/comm1` as an agent with `{ agentCommissionInr: 5000, status: 'paid' }`. -> `PERMISSION_DENIED`
7. **Shadow Field Injection**: Updating `/products/prod1` with an extra undeclared key `{ isFeaturedAdminOverride: true }`. -> `PERMISSION_DENIED`
8. **Unverified Email Spoofing**: Admin email claim with `request.auth.token.email_verified == false`. -> `PERMISSION_DENIED`
9. **Cross-Customer Order Snooping**: Listing `/orders` without scoping to `customerId == auth.uid` or reading another user's `/orders/otherOrder`. -> `PERMISSION_DENIED`
10. **Terminal Order Mutation**: Seller attempting to update an order whose `orderStatus` is already `'cancelled'` or `'refunded'`, or whose `paymentStatus != 'verified'`. -> `PERMISSION_DENIED`
11. **Backdated Timestamp Poisoning**: Creating `/orders/order1` with a forged past `createdAt` timestamp instead of `request.time`. -> `PERMISSION_DENIED`
12. **Audit Log Tampering**: Attempting to update or delete `/auditLogs/log1` to erase financial history. -> `PERMISSION_DENIED`
