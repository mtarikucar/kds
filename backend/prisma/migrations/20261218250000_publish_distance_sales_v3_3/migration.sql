-- @doctor:idempotent verified=guarded by NOT EXISTS on (kind, version '3.3', locale): a re-run inserts nothing and demotes nothing. Only legal_documents is touched; older versions stay for the consent audit.
--
-- Publish v3.3 of the Mesafeli Satış Sözleşmesi (tr): no free package. §4.3
-- no longer promises a free core that keeps working after a lapse (a tenant
-- with no package keeps read and export access, no new records), and §6.1
-- states the 14-day free trial and that a package is needed after it. Same
-- pattern as 20261216130000_publish_distance_sales_v3_2; the body mirrors
-- backend/prisma/seeds/legal/distance-sales.tr.md.

BEGIN;

UPDATE legal_documents SET "isCurrent" = false, "updatedAt" = NOW()
 WHERE kind = 'DISTANCE_SALES' AND locale = 'tr' AND "isCurrent" = true
   AND NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'DISTANCE_SALES' AND locale = 'tr' AND version = '3.3');
INSERT INTO legal_documents (id, kind, version, locale, title, "bodyMarkdown", "effectiveAt", "isCurrent", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'DISTANCE_SALES', '3.3', 'tr', 'Mesafeli Satış Sözleşmesi', $ds_body$
# Mesafeli Satış Sözleşmesi

## HummyTummy — Mesafeli Hizmet Satış Sözleşmesi

**Son Güncelleme:** 18 Aralık 2026 | **Sürüm:** 3.3

İşbu sözleşme, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümleri uyarınca düzenlenmiştir.

---

## MADDE 1 — TARAFLAR

**SATICI (Hizmet Sağlayıcı):**
- Ad Soyad: Beyza Uçar (şahıs işletmesi, HummyTummy markası ile faaliyet gösterir)
- Vergi Dairesi: Ereğli
- Vergi Kimlik No: 8841014310
- Adres: Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1 Ereğli / Konya
- E-posta: contact@hummytummy.com
- Telefon: +90 850 840 73 03
- Web: https://hummytummy.com

**ALICI (Abone):**
Platformda hesap oluşturan veya abonelik başlatan gerçek ya da tüzel kişi. Alıcının kimlik ve iletişim bilgileri hesap oluşturma sırasında kaydedilir ve sipariş onayında görüntülenir.

---

## MADDE 2 — KONU

İşbu sözleşme, Alıcının HummyTummy platformu üzerinden satın aldığı veya abone olduğu dijital hizmetler (SaaS abonelikleri), yazılım eklentileri ve donanım ürünlerinin satışına ilişkin tarafların hak ve yükümlülüklerini düzenler.

---

## MADDE 3 — HİZMET VE ÜRÜN TANIMLARI

### 3.1 SaaS Abonelikleri
HummyTummy, restoran ve kafe işletmelerine yönelik bulut tabanlı bir yönetim platformu sunar (POS, QR menü, mutfak ekranı, sipariş yönetimi, raporlama ve benzeri modüller). Satın alınan paketin kapsamı, süresi ve toplam bedeli (vergiler dahil) ödeme ekranında ve sipariş özetinde açıkça gösterilir.

### 3.2 Yazılım Eklentileri
Aboneliğe ek olarak satın alınabilen modüler özellikler (örneğin e-Fatura entegrasyonu, SMS paketi, paket servis entegrasyonu). Her eklentinin özellikleri ve fiyatı satın alma ekranında açıkça belirtilir.

### 3.3 Donanım Ürünleri
POS terminalleri, mutfak ekranları, yazıcılar, tabletler ve aksesuarlar. Her ürünün teknik özellikleri, garanti süresi ve fiyatı ürün detay sayfasında belirtilir.

---

## MADDE 4 — FİYAT VE ÖDEME

### 4.1 Fiyatlandırma
- Tüm fiyatlar Türk Lirası (TRY) cinsindendir. Vergiler dahil toplam tutar ödeme ekranında gösterilir.
- Abonelikler aylık veya yıllık olarak faturalanır. Aylık fiyat, yıllık liste fiyatının on ikide birinin %20 fazlasıdır (en yakın 10 TL'ye yuvarlanır); yıllık ödeme bu nedenle daha avantajlıdır. Kurucu müşteri paketi gibi kampanyalar yalnızca yıllık ödemede geçerlidir.
- Fiyat değişiklikleri mevcut abonelik dönemini etkilemez; bir sonraki dönemin başından itibaren geçerli olur ve en az 30 gün önce bildirilir.

### 4.2 Ödeme Yöntemleri
- **Kredi/Banka Kartı:** PayTR güvenli ödeme altyapısı üzerinden (3D Secure destekli). Kart bilgileri doğrudan PayTR'ye iletilir; Satıcının sunucularına ulaşmaz ve Satıcı tarafından saklanmaz.
- **Banka Havalesi/EFT:** Ödeme ekranında gösterilen hesaba, dekonttaki referans numarası ile.

### 4.3 Kart Saklama ve Otomatik Yenileme
- Yıllık kalemler (lisans, modül, entegrasyon, kapasite) yıl dönümünde yenilenir. Alıcı, ödeme sayfasında "Otomatik yenileme" seçeneğini işaretleyerek kartının PayTR nezdinde saklanmasına ve yenileme bedelinin bu karttan otomatik olarak tahsil edilmesine onay verebilir. Bu seçenek isteğe bağlıdır; işaretlenmezse yenileme ödemesi Alıcı tarafından elle yapılır.
- Kart bilgileri yalnızca PayTR tarafından saklanır. Satıcı kart numarasını, son kullanma tarihini veya güvenlik kodunu görmez ve saklamaz; yalnızca PayTR'nin verdiği anonim kart anahtarını ve kartın son dört hanesi, bankası gibi gösterim bilgilerini tutar.
- Otomatik yenileme açıksa, yenileme bedeli lisans süresinin bitiminden **1 gün önce** kayıtlı karttan tahsil edilir. Tahsil edilen tutar, yenileme tarihinde geçerli olan yenileme fiyatıdır (kurucu müşteri yenileme fiyatı gibi kampanya koşulları, yalnızca ilgili kampanyada belirtilen dönem için uygulanır). Yıllık yenilemede tutar ve tarih, yenileme tarihinden 30, 7 ve 1 gün önce e-posta ile bildirilir.
- **Aylık ödeme:** Alıcı aylık ödemeyi seçerse kartının PayTR nezdinde saklanması ve otomatik yenilemenin açılması zorunludur; aylık bedel her ay, aylık dönemin bitiminden **1 gün önce** kayıtlı karttan otomatik olarak tahsil edilir ve tutar ile tarih bir gün önce e-posta ile bildirilir. Aylık dönemler lisansın ilk satın alındığı günden itibaren birer takvim ayı ilerler (ayın son günlerinde, kısa aylarda ayın son günü esas alınır). Alıcı otomatik yenilemeyi kapatırsa veya kartını silerse hizmet, ödenmiş ayın sonuna kadar devam eder ve sonrasında yenilenmez. Alıcı yıllık ve aylık ödeme arasında panelden geçiş yapabilir; geçiş bir sonraki yenilemede uygulanır.
- Alıcı, otomatik yenilemeyi ve kayıtlı kartını yönetim panelindeki **Lisans & Erişim → Otomatik yenileme** bölümünden istediği zaman kapatabilir veya silebilir. Kapatma, henüz tahsil edilmemiş yenilemeler için geçerlidir.
- Otomatik yenileme ile yapılan tahsilatlar için, İade Politikası'nda ve işbu sözleşmede belirtilenler dışında kısmi veya kullanılmayan süreye karşılık iade yapılmaz.

### 4.4 Başarısız Ödeme
- Otomatik yenileme tahsilatı başarısız olursa, yenileme tarihinden 1 gün önce başlayarak günde bir kez olmak üzere en fazla 4 kez yeniden denenir ve her başarısız denemede Alıcıya e-posta ile bilgi verilir.
- Yenileme, yenileme tarihinden itibaren 7 günlük ek süre içinde ödenmezse ilgili kalemlere erişim kapanır. Hiçbir paketi kalmayan Alıcı verilerini görüntüleyebilir ve dışa aktarabilir, ancak yeni kayıt (sipariş, menü değişikliği vb.) yapamaz; hiçbir veri silinmez. Ödeme yapıldığında erişim aynen geri açılır.

---

## MADDE 5 — TESLİMAT

### 5.1 Dijital Hizmetler (SaaS)
Abonelikler ve yazılım eklentileri, ödemenin onaylanmasından hemen sonra etkinleşir. Teslimat, dijital ortamda erişim yetkisi sağlanarak gerçekleştirilir.

### 5.2 Donanım Ürünleri
- Kargo ile teslimat: Sipariş onayından itibaren 3–7 iş günü.
- Kargo ücreti sipariş ekranında belirtilir.
- Teslimat adresi, sipariş sırasında belirtilen adrestir.
- Ürünler fabrika ambalajında, hasar görmemiş şekilde teslim edilir.

---

## MADDE 6 — CAYMA HAKKI

### 6.1 Dijital Hizmetler
Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesi uyarınca, elektronik ortamda anında ifa edilen hizmetlerde ve tüketiciye anında teslim edilen gayrimaddi mallarda, Alıcının onayıyla ifaya başlanmışsa (hesap veya paket etkinleştirildiğinde) cayma hakkı kullanılamaz. Ancak:
- Yeni hesaplar **14 gün ücretsiz deneme** ile açılır; deneme için kart bilgisi istenmez ve herhangi bir ücret alınmaz. Deneme süresi içinde hesap her zaman kapatılabilir.
- Deneme sona erdiğinde hizmetin kullanımına devam etmek için bir paket (Başlangıç, Standart ya da Pro) satın alınması gerekir; paket satın alınmazsa veriler silinmez, yalnızca görüntülenebilir ve dışa aktarılabilir.

### 6.2 Donanım Ürünleri
- Teslim tarihinden itibaren **14 gün** içinde cayma hakkı kullanılabilir.
- Ürünün ambalajı açılmamış, kullanılmamış ve hasar görmemiş olması gerekir.
- Cayma bildirimi contact@hummytummy.com adresine yazılı olarak yapılır.
- İade kargosunu Alıcı karşılar (ürün kusurluysa Satıcı karşılar).
- Ürün bedeli, cayma bildiriminin Satıcıya ulaşmasından itibaren **14 gün içinde** iade edilir.

### 6.3 Cayma Hakkının Kullanılamadığı Durumlar
- Kişiselleştirilen veya kişiye özel üretilen donanım ürünleri.
- İfasına Alıcının onayıyla başlanan dijital hizmetler.
- Kullanılmış, hasarlı veya ambalajı açılmış ürünler.

---

## MADDE 7 — GARANTİ

### 7.1 Dijital Hizmetler
HummyTummy, platform erişiminin yıllık %99,5 oranında kesintisiz sağlanmasını hedefler. Planlı bakım çalışmaları önceden bildirilir. Kesintilerden kaynaklanan zararlar için sorumluluk, ilgili dönemin abonelik bedelini aşmaz.

### 7.2 Donanım Ürünleri
- Her donanım ürününün garanti süresi ürün detay sayfasında belirtilir (6–24 ay).
- Garanti, normal kullanım koşullarındaki imalat hatalarını kapsar.
- Fiziksel hasar, su hasarı, yetkisiz müdahale ve yanlış kullanım garanti dışındadır.
- Garanti talepleri contact@hummytummy.com üzerinden başlatılır.

---

## MADDE 8 — TARAFLARIN HAK VE YÜKÜMLÜLÜKLERİ

### 8.1 Satıcının Yükümlülükleri
- Hizmeti sözleşme şartlarına uygun olarak sunmak.
- Kişisel verileri KVKK kapsamında korumak.
- Teknik destek sağlamak (paket kapsamına göre).
- Fiyat değişikliklerini önceden bildirmek.

### 8.2 Alıcının Yükümlülükleri
- Doğru ve güncel bilgi sağlamak.
- Ödeme yükümlülüklerini zamanında yerine getirmek.
- Platformu yasal amaçlarla kullanmak.
- Hesap güvenliğini sağlamak (şifre, iki aşamalı doğrulama).
- Üçüncü kişilere yetkisiz erişim vermemek.

---

## MADDE 9 — UYUŞMAZLIK ÇÖZÜMÜ

İşbu sözleşmeden doğan uyuşmazlıklarda Tüketici Hakem Heyetleri ve Tüketici Mahkemeleri yetkilidir. Başvuru sınırları, T.C. Ticaret Bakanlığı tarafından her yıl belirlenen tutarlara tabidir.

---

## MADDE 10 — YÜRÜRLÜK

İşbu sözleşme, Alıcının platformda hesap oluşturması ve/veya abonelik satın alması ile birlikte yürürlüğe girer. Alıcı, satın alma işleminden önce sözleşmenin tamamını okuduğunu ve kabul ettiğini beyan eder.

---

## MADDE 11 — DİĞER HÜKÜMLER

- Satıcı, 30 gün önceden bildirimde bulunarak sözleşme şartlarını güncelleyebilir.
- Mücbir sebepler (doğal afet, savaş, salgın, altyapı arızası) nedeniyle hizmette yaşanan aksamalardan Satıcı sorumlu tutulamaz.
- İşbu sözleşme Türkiye Cumhuriyeti hukukuna tabidir.

---

*6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği kapsamında düzenlenmiştir.*
$ds_body$, NOW(), true, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'DISTANCE_SALES' AND locale = 'tr' AND version = '3.3');

COMMIT;
