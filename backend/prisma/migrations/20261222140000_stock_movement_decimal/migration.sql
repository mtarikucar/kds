-- Weighed products leave the shelf in grams (0,350 kg), not whole units.
-- INTEGER -> DECIMAL keeps every stored value.
ALTER TABLE "stock_movements" ALTER COLUMN "quantity" TYPE DECIMAL(10,3);
