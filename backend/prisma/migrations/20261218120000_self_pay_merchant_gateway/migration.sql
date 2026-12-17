-- QR self-pay is collected through the restaurant's own PayTR/iyzico account.
ALTER TABLE "pending_self_payments" ADD COLUMN "gateway" TEXT;
ALTER TABLE "pending_self_payments" ADD COLUMN "returnUrl" TEXT;
