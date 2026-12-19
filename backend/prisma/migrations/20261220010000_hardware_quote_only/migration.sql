-- @doctor:idempotent verified=yalnızca hardware_products.saleMode'u DIRECT_SALE'den QUOTE_ONLY'ye çevirir; tekrar çalıştırma no-op.
--
-- Donanım satışı "teklif iste" modeline geçiyor (Aralık 2026).
-- HummyTummy donanım stoğu tutmuyor (her kalem available=0), fiyatlar Haziran
-- 2026'dan kalma ve piyasanın altında; ödeme adımı stoksuz ürünü zaten
-- reddediyordu, yani bugün kimse cihaz satın alamıyordu. Muadiller (Menulux,
-- robotPOS) donanımı teklifle satıyor. Talep admin@hummytummy.com'a düşer,
-- fiyat verilir, işletme onaylayınca tedarikçi doğrudan gönderir.
--
-- Kapsam:
--  * Fiziksel cihazlar (servis dışı) DIRECT_SALE -> QUOTE_ONLY. Banka POS'u
--    (PARTNER_REDIRECT) ve önerilen terazi (RECOMMENDED_ONLY) olduğu gibi.
--  * Yerinde (onsite) hizmetler -> QUOTE_ONLY: kadrolu kurulumcu yok.
--    Uzaktan hizmetler (menü aktarımı, e-Fatura kurulumu), danışmanlık ve
--    3D baskı (print3d_*) doğrudan satışta kalır.
-- Stok/sipariş satırlarına dokunulmaz.
UPDATE "hardware_products"
   SET "saleMode" = 'QUOTE_ONLY', "updatedAt" = NOW()
 WHERE "saleMode" = 'DIRECT_SALE'
   AND "category" <> 'service';

UPDATE "hardware_products"
   SET "saleMode" = 'QUOTE_ONLY', "updatedAt" = NOW()
 WHERE "saleMode" = 'DIRECT_SALE'
   AND "category" = 'service'
   AND "sku" NOT LIKE 'print3d%'
   AND "serviceMeta"->>'serviceType' = 'onsite';
