ALTER TABLE "products" ADD COLUMN "soldByWeight" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "order_items" ADD COLUMN "weightGrams" INTEGER;
