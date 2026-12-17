-- Guest says how they will pay when asking for the bill (CARD = bring the card terminal, CASH).
ALTER TABLE "bill_requests" ADD COLUMN "paymentMethod" TEXT;
