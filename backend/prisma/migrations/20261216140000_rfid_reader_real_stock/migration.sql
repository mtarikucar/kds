-- The card-shift catalog migration (20260820160000) seeded the RFID card
-- reader with 25 units of stock that never existed: there is no supplier
-- and no warehouse. The store therefore offered it as "in stock" and would
-- have taken money for a device nobody can ship. Zero the invented stock;
-- a row that has really moved (allocated or shipped) is left alone.
UPDATE "hardware_inventory" hi
   SET "available" = 0, "updatedAt" = NOW()
  FROM "hardware_products" hp
 WHERE hi."productId" = hp."id"
   AND hp."sku" = 'card-reader-rfid-usb-hid'
   AND hi."allocated" = 0
   AND hi."shipped" = 0;

UPDATE "hardware_products"
   SET "stockStatus" = 'out_of_stock', "updatedAt" = NOW()
 WHERE "sku" = 'card-reader-rfid-usb-hid'
   AND NOT EXISTS (
     SELECT 1 FROM "hardware_inventory" hi
      WHERE hi."productId" = "hardware_products"."id" AND hi."available" > 0
   );
