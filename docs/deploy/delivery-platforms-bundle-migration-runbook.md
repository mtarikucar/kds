# `delivery_platforms` bundle — Migration Deploy Runbook

> **Migration:** `backend/prisma/migrations/20260820140000_delivery_platforms_bundle/`
> (`migration.sql` + `down.sql`). Collapses three separately-priced delivery
> add-ons (`delivery_yemeksepeti`, `delivery_getir`, `delivery_trendyol_yemek`,
> ₺2.490 each) into one `delivery_platforms` bundle (₺2.499, four platforms),
> archives the three retired codes, and migrates existing ownership onto the
> bundle.
>
> **Provenance:** this file is the tracked, canonical copy of the operator
> procedure produced by the `2026-08-20-paket-servis-tek-paket-ve-semt` task
> series (Task 3's R15/R16/R17 rulings + Task 12's R1-R4 additions + the
> branch-review fix wave's I1/I2 findings). The working notes it was
> assembled from live at
> `.superpowers/sdd/2026-08-20-paket-servis-tek-paket-ve-semt/task-12-report.md`
> §6, which is **gitignored** (`.superpowers/sdd/.gitignore` is `*`) and does
> not survive the worktree — this file is the one that does. The
> implementation plan (`docs/superpowers/plans/2026-08-20-paket-servis-tek-paket-ve-semt.md`)
> carries an abbreviated 6-item version inline (Adım 6); this file is the
> complete, authoritative version and supersedes it for deploy purposes.

## Deploy prosedürü — atlanamaz

### Geri alma (rollback) riskleri

**1. `down.sql`'in `DELETE FROM "audit_logs"` adımı sertleştirilmiş bir kurulumda
`permission denied` alabilir.** `20260820140000_delivery_platforms_bundle/down.sql`'in 3.
üst-seviye ifadesi (dedupe damgalarını geri alan blok) `DELETE FROM "audit_logs"` çalıştırır.
`20260523200000_audit_append_only_role`'un ops notunda tarif edilen, **hiçbir migration
dosyasında yer almayan, elle** uygulanan `REVOKE UPDATE, DELETE ON "audit_logs" FROM
<app_user>` adımlarını uygulamış bir kurulumda bu rollback izin hatası alır ve transaction
geri sarar — sessiz bozulma değil, gürültülü hata. Standart (append-only revoke'ları elle
uygulanmamış) kurulum bundan etkilenmez. Bu migration'ın rollback'i gerekiyorsa `audit_logs`
üzerindeki DELETE hakkı geçici olarak iade edilmeli, rollback tamamlandıktan sonra tekrar
alınmalıdır.

**Rollback'i her zaman `psql --single-transaction` (ya da eşdeğer bir tek-transaction
sarmalayıcı) ile çalıştır.** `down.sql`'in 1. ve 2. üst-seviye ifadeleri SIRA-BAĞIMLIDIR: 1.
ifade dedupe ile kapatılan satırları eski statülerine döndürür, 2. ifade taşınan satırları
özgün SKU'larına geri yazar. Autocommit modunda ikisi arasında bir hata (ör. yukarıdaki
`permission denied` senaryosu farklı bir noktada patlarsa, ya da bağlantı kopması gibi
başka bir ara-kesinti) transaction'ı YARIM bırakır: bir kiracı hem eski kod satırında hem de
paket satırında `active` kalabilir ve yenilemede **ÇİFT FATURALANIR**. `--single-transaction`
(ya da migration aracının kendi transaction sarmalayıcısı, örn. `prisma migrate` down
uygulamıyor ama elle `psql -f down.sql` çalıştırılıyorsa bu bayrak ZORUNLUDUR) bunu ya hep ya
hiç yapar; ara-kesinti transaction'ı geri sarar, hiçbir satır yarım kalmaz.

**2. `down` sonrasında, `up`'ı tekrar uygulamadan önce `prisma db seed` ÇALIŞTIRMA.**
`down.sql` her emekliye ayrılan kodu damgalanmış ÖNCEKİ statüsüne döndürür (bir operatör
migration'dan önce bir kodu elle `draft`ta bırakmışsa, down onu `draft`a geri getirir;
`up`'ın 2a adımının `audit_logs`'a yazdığı `migratedPriorStatus` damgasından okur). Ama
`backend/prisma/seeds/seed-marketplace.ts`'in arşivleme bloğu, `RETIRED_ADDON_CODES`
listesindeki HER kodu `status != 'archived'` olduğu sürece KOŞULSUZ `archived` yapar ve bunu
hesaba katmaz. `down` ile yeniden `up` arasında `prisma db seed` çalıştırılırsa, down'ın az
önce geri getirdiği kod tekrar `archived` olur — down'ın kasıtlı kararı sessizce ezilir. Dar
bir pencere, ama rollback tam olarak birinin "her şeyi sıfırlamak" için seed çalıştırdığı
andır. Sıra: `down` uygula → gerekiyorsa mutabakat/onarım yap → `up`'ı tekrar uygula. Seed'i
bu ikisinin arasına SOKMA.

**3. Dedupe adımı, fazladan şube satırının kalan ödenmiş günlerini krediyle telafi etmeden
kapatıyor.** `migration.sql`'in dedupe adımı (3b), aynı (tenantId, branchId) altında birden
fazla eski-SKU teslimat satırı varsa fazlalıkları `cancelled` yapar ve o satırların KALAN
ÖDENMİŞ GÜNLERİ için hiçbir kredi/iade üretmez. Hayatta kalan satır en uzağa ödenmiş olandır
(`currentPeriodEnd DESC NULLS LAST`), yani kayıp en aza indirilmiştir ama sıfır değildir:
aynı şubede iki platform tutan bir kiracı, kapatılan satırın kalan günlerini kaybeder. Bu
artık **uçuş-öncesi kilit içinde bir üçüncü sayımla deploy sırasında da görünür**: aynı
şubede emekliye ayrılan üç SKU'dan ikisini veya daha fazlasını `'active'` tutan kiracılar
varsa, migration (statement 0'ın `DO $$ … $$` bloğu) `RAISE NOTICE` ile bunları psql
çıktısına yazar — **deploy'u durdurmaz**, yalnız bildirir (bkz. §"Uçuş-öncesi kilit"
maddesi altındaki 3. sayım). Veri kurtarılabilir — kapatılan her satırın önceki
`status`/`cancelledAt`/`endedAt` değerleri `pricingMeta.migratedPrior*` damgasında durur,
`currentPeriodEnd` hiç değiştirilmez. **Deploy'dan sonra** etkilenen kiracıları bulmak için:

    SELECT ta."id", ta."tenantId", ta."branchId",
           ta."pricingMeta"->>'migratedPriorStatus'      AS prior_status,
           ta."pricingMeta"->>'migratedPriorCancelledAt'  AS prior_cancelled_at,
           ta."pricingMeta"->>'migratedPriorEndedAt'      AS prior_ended_at,
           ta."currentPeriodEnd"
      FROM "tenant_addons" ta
     WHERE ta."pricingMeta" ? 'migratedPriorStatus';

Boş dönmezse her satır için ticari karar (kredi, süre uzatımı ya da "paket zaten dördünü de
kapsıyordu" iletişimi) operatör tarafından verilmeli ve uygulanmalıdır — migration bunu
otomatik yapmaz.

### Standing limitation — boş ortamda migration zinciri (yeni ortam kurulumu ENGELLİ)

**4. `prisma migrate deploy` boş bir veritabanında commit edilmiş migration zincirini
oynatamıyor.** Bu, bu PR'ın SQL'inden bağımsız, önceden var olan bir altyapı kusuru (Görev
3'ün raporu da bağımsız olarak aynı hatayı buldu); bu görevde **doğrulandı, DÜZELTİLMEDİ**
(ayrı bir remediation görevi). Atılabilir, sıfırdan bir Postgres 16 konteynerinde:

    $ npx prisma migrate deploy
    Applying migration `20250109_subscription_system`
    Applying migration `20251019101646_init`
    Applying migration `20251202074317_add_spatial_mapping`
    Error: P3018
    Database error code: 42P07
    Database error: ERROR: relation "tenants" already exists

`20251202074317_add_spatial_mapping` (Aralık 2025) `init`'in zaten yarattığı 21 tabloyu
tekrar `CREATE TABLE` ile yaratmaya çalışıyor (artımlı diff değil, tam şema anlık görüntüsü).
`migrate resolve --applied` ile bu migration'ı atlamak, hatayı bir SONRAKİ migration'a
kaydırıyor — çünkü atlanan migration'ın kendisi yalnızca o 21 tabloyu değil, başka 19 tabloyu
da yaratıyordu ve onlar da hiç oluşmuyor:

    $ npx prisma migrate resolve --applied 20251202074317_add_spatial_mapping
    Migration 20251202074317_add_spatial_mapping marked as applied.
    $ npx prisma migrate deploy
    Applying migration `20251229143800_add_discount_and_public_stats`
    Error: P3018
    Database error code: 42P01
    Database error: ERROR: relation "z_reports" does not exist

Bugün sıfırdan yeni bir ortama (staging, ikinci ülke) çıkmanın **tek çalışan yolu**
`schema.prisma`'dan `prisma db push` — bu, migration geçmişini tamamen atlar:

    DATABASE_URL='...' npx prisma db push --skip-generate --accept-data-loss

**Prod etkilenmiyor** — prod zaten var olan bir veritabanına yalnızca YENİ migration'ları
uyguluyor, sıfırdan zinciri hiç oynatmıyor. Ama bu düzeltilene kadar **sıfırdan bir staging
ya da ikinci-ülke ortamı ayağa kaldırmak migration zinciriyle ENGELLİDİR** — yalnız
`db push` ile, yalnız migration geçmişi kaybedilerek mümkündür. Bunu düzeltmeye bu görevde
GİRİŞİLMEDİ; ayrı bir remediation görevi gerekiyor.

### Uçuş-öncesi kilit ve yıl-dönümü kontrolleri

**5. Uçuş-öncesi kilit.** `INTENT_TTL_HOURS = 48`. Migration, emekliye ayrılan bir SKU'yu
adlandıran ödenmiş-ama-provision-edilmemiş bir checkout intent varken `RAISE EXCEPTION` ile
çalışmayı reddeder. Deploy penceresini düşük trafikli saate al ve **önceden** prod'da şunu
çalıştır:

    SELECT count(*) FROM checkout_intents ci
     WHERE ci.status IN ('pending','succeeded') AND ci."provisionedAt" IS NULL
       AND (ci."expiresAt" IS NULL OR ci."expiresAt" > NOW())
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(ci."cartJson"->'items') it
                    WHERE it->>'code' IN ('delivery_yemeksepeti','delivery_getir','delivery_trendyol_yemek'));

Sıfır dönene kadar bekle (en fazla 48 saat), sonra deploy et. **Kilit kaldırılmaz** —
kaldırmak sessiz para/hizmet uyuşmazlığını geri getirir (kart çekilir, provision reddedilir,
otomatik iade rayı yoktur).

**6. Yıl dönümü gelmiş açık döngüler.** Migration yalnız **gelecek** yıl dönümlü açık
döngüleri siler. Deploy'dan önce prod'da şunu çalıştır:

    SELECT rc.id, rc."tenantId", rc."anniversaryAt", rc."totalCents" FROM renewal_cycles rc
     WHERE rc.status='open' AND rc."paymentRef" IS NULL
       AND rc."anniversaryAt" <= NOW() + INTERVAL '1 day'
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(rc."cartJson"->'items') it
                    WHERE it->>'code' IN ('delivery_yemeksepeti','delivery_getir','delivery_trendyol_yemek'));

Liste **boş olmalıdır**. Boş değilse operatör her satır için ya döngüyü elle `cancelled`
yapıp yeni yıl dönümü döngüsünü bekler ya da farkı elle tahsil eder. Bu satırlar migration
tarafından **silinmez**: silinseydi hem fatura hem de `lapseUnpaidCycles` tetikleyicisi yok
olur, kiracı ödediği yetkiyi süresiz bedava kullanırdı.

**7. Üçüncü sayım — aynı şubede iki+ eski SKU (`RAISE NOTICE`, deploy'u DURDURMAZ).**
Statement 0'ın `DO $$ … $$` bloğu, yukarıdaki iki `RAISE EXCEPTION` guard'ının yanında salt
okunur üçüncü bir sayım da yapar: aynı (tenantId, branchId) altında emekliye ayrılan üç
SKU'dan ikisini veya daha fazlasını `'active'` tutan kiracılar. Bu iki guard'dan FARKLI bir
kategoridir ve deploy'u durdurmaz — sebebi: onlar devam etmenin bir kartı çekip hiçbir şey
provision ETMEMESİ anlamına geldiği, uçuş-içi ve kurtarılamaz bir hatayı önlerken; bu üçüncüsü
zaten gerçekleşmiş, damgadan kurtarılabilir, tutarı bilinen bir muhasebe kaybını (madde 3'teki
dedupe kaybı) BİLDİRİR. Deploy çıktısında bu NOTICE görünürse etkilenen kiracı id'lerini not
al ve madde 3'teki mutabakat sorgusunu deploy'dan sonra çalıştır.

**8. Sıfır-satır varsayımı.** Bugün canlı ödeyen kiracı yoktur; yukarıdaki iki `EXCEPTION`
sorgusu da 0 dönmelidir. Bu bir **varsayımdır, garanti değil**. Sıfırdan farklı dönen olursa
deploy durur ve 5./6. prosedür işletilir. "Nasılsa boş" diyerek atlamak, bu değişikliğin
kapattığı para/hizmet uyuşmazlığını geri getirir. (Madde 7'nin `NOTICE`'ı bu varsayımın
parçası DEĞİLDİR — o durdurmaz, yalnız bildirir; sıfır olmayan bir sayım deploy'u
engellemez.)

**9. Elle reprojection GEREKMEZ.** Mülkiyet taşındığında projektör kaynağı
`addon:<eski_kod>:<id>`'den `addon:delivery_platforms:<id>`'ye kayar. Gece 03:15 reconcile
(`plan-projector.service.ts`, `@Cron("15 3 * * *")`) bayat kaynağı süpürür; deploy sonrası
`POST /superadmin/entitlements/reproject` çağırmaya gerek yoktur. Grant kesintisi de olmaz:
projektör `TenantAddOn`'u katalog satırının `status`'una bakmadan okur, arşivli satır döngü
ortasında hiçbir şeyi kapatmaz.

**10. Elle yapılacak iş — otomasyonu yok.** `HummyTummy-Ozellikler-Sunumu.pdf`
`presentation/` kaynaklarından yeniden üretilecek. Bunun için bir script/CI adımı yok;
elle iş olarak kayda geçiriliyor, sahte bir adım uydurulmadı.

**11. Merge sırası.** Bu PR → kartlı vardiya → 3D baskı. `alacarte-catalog-migration.spec.ts`
katlama mekanizmasının ve `introduced` hesabının sahibi bu PR'dır.
