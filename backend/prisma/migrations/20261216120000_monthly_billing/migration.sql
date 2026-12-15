-- @doctor:idempotent verified=only ADD COLUMN IF NOT EXISTS; every new column is nullable or has a default, so existing rows keep their meaning (annual). Re-running converges to the same state; no existing row is modified.
--
-- 20261216120000_monthly_billing
-- Monthly billing next to yearly (owner decision 15 Dec 2026).
--   1. marketplace_addons.monthlyPriceCents — optional operator override of the
--      derived monthly price (yearly / 12 × 1.2, nearest 10 TL).
--   2. tenant_billing_profiles.pendingBillingInterval — an interval switch made
--      in the panel, applied at the next renewal.
--   3. renewal_cycles.billingInterval — the interval a cycle's cart is priced in.
--   4. paytr_payment_sessions.requireStoreCard / billingInterval — monthly
--      purchases must store the card (box shown ticked and locked).
--
-- Table names snake_case: CI uses `prisma db push` and never runs this SQL.

ALTER TABLE "marketplace_addons" ADD COLUMN IF NOT EXISTS "monthlyPriceCents" INTEGER;

ALTER TABLE "tenant_billing_profiles" ADD COLUMN IF NOT EXISTS "pendingBillingInterval" TEXT;

ALTER TABLE "renewal_cycles" ADD COLUMN IF NOT EXISTS "billingInterval" TEXT NOT NULL DEFAULT 'annual';

ALTER TABLE "paytr_payment_sessions" ADD COLUMN IF NOT EXISTS "requireStoreCard" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "paytr_payment_sessions" ADD COLUMN IF NOT EXISTS "billingInterval" TEXT;
