-- Publish v3.0 of KVKK / Mesafeli Satış / İade Politikası (tr).
-- Real seller identity from the tax certificate + proper Turkish characters.
-- Idempotent per kind: if (kind, '3.0', 'tr') already exists nothing happens;
-- otherwise the current tr row of that kind is demoted (kept for consent audit)
-- and the new row becomes current. Bodies mirror backend/prisma/seeds/legal/*.tr.md.

BEGIN;

-- KVKK -> 3.0
UPDATE legal_documents SET "isCurrent" = false, "updatedAt" = NOW()
 WHERE kind = 'KVKK' AND locale = 'tr' AND "isCurrent" = true
   AND NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'KVKK' AND locale = 'tr' AND version = '3.0');
INSERT INTO legal_documents (id, kind, version, locale, title, "bodyMarkdown", "effectiveAt", "isCurrent", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'KVKK', '3.0', 'tr', 'KVKK Aydınlatma Metni', $kvkk_body$
# KVKK Aydınlatma Metni

## HummyTummy — Kişisel Verilerin İşlenmesine İlişkin Aydınlatma Metni

**Son Güncelleme:** 9 Aralık 2026 | **Sürüm:** 3.0

HummyTummy markası ile faaliyet gösteren Beyza Uçar ("HummyTummy" veya "Veri Sorumlusu"), 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") kapsamında veri sorumlusu sıfatıyla kişisel verilerinizin hukuka uygun şekilde işlenmesini sağlamakla yükümlüdür. İşbu aydınlatma metni, KVKK'nın 10. maddesi ile Aydınlatma Yükümlülüğünün Yerine Getirilmesinde Uyulacak Usul ve Esaslar Hakkında Tebliğ uyarınca hazırlanmıştır.

---

## 1. Veri Sorumlusunun Kimliği

**Ad Soyad:** Beyza Uçar (şahıs işletmesi)  
**Vergi Dairesi:** Ereğli  
**Vergi Kimlik No:** 8841014310  
**Adres:** Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1 Ereğli / Konya  
**E-posta:** contact@hummytummy.com  
**Web:** https://hummytummy.com

---

## 2. İşlenen Kişisel Veriler ve Kategorileri

### 2.1 Kimlik Bilgileri
Ad, soyad, T.C. kimlik numarası (fatura için), vergi kimlik numarası (kurumsal müşteriler).

### 2.2 İletişim Bilgileri
E-posta adresi, telefon numarası, işletme adresi, fatura adresi.

### 2.3 Finansal Bilgiler
Banka hesap bilgileri (IBAN), fatura bilgileri, ödeme geçmişi, abonelik paketi ve süresi. Kredi kartı bilgileri tarafımızca saklanmaz; ödeme işlemleri PayTR ödeme altyapısı üzerinden gerçekleştirilir.

### 2.4 İşletme Bilgileri
İşletme adı, şube bilgileri, menü içerikleri, ürün ve kategori bilgileri, masa düzeni, personel bilgileri (işletme yöneticisi tarafından girilen), sipariş geçmişi, satış raporları.

### 2.5 Teknik ve Kullanım Bilgileri
IP adresi, tarayıcı türü ve sürümü, cihaz bilgileri, oturum açma/kapama zamanları, platform kullanım istatistikleri, hata günlükleri (log), çerez bilgileri.

### 2.6 Pazarlama ve İletişim Bilgileri
Pazarlama izni tercihleri, bildirim tercihleri, kampanya katılım bilgileri, müşteri memnuniyeti anketleri.

---

## 3. Kişisel Verilerin İşlenme Amaçları

Kişisel verileriniz aşağıdaki amaçlarla işlenmektedir:

- **Hizmet Sunumu:** Platformun (POS, QR menü, mutfak ekranı, sipariş yönetimi, stok takibi) kullanılabilmesi, hesap oluşturma ve yönetimi.
- **Abonelik ve Ödeme Yönetimi:** Aboneliklerin yönetimi, faturalama, ödeme işlemlerinin gerçekleştirilmesi, deneme süresinin takibi.
- **Yasal Yükümlülükler:** Vergi mevzuatı, e-fatura düzenlemeleri, muhasebe kayıtları ve diğer yasal yükümlülüklerin yerine getirilmesi.
- **Müşteri Desteği:** Teknik destek talepleri, şikâyet yönetimi, canlı destek hizmetleri.
- **Ürün Geliştirme:** Platform performansının izlenmesi, hata tespiti, kullanıcı deneyiminin iyileştirilmesi, yeni özelliklerin geliştirilmesi.
- **Pazarlama ve Tanıtım:** Rıza vermeniz hâlinde kampanya, indirim ve yenilik duyuruları, e-posta ve SMS bildirimleri.
- **Güvenlik:** Yetkisiz erişimin önlenmesi, dolandırıcılık tespiti, hesap güvenliği.
- **İstatistik ve Raporlama:** Anonim kullanım istatistikleri ve sektör analizi (kişisel veri içermeyen toplu veriler).

---

## 4. Kişisel Verilerin Aktarılması

Kişisel verileriniz aşağıdaki taraflarla ve amaçlarla paylaşılabilir:

| Alıcı | Amaç | Hukuki Dayanak |
|-------|------|----------------|
| PayTR Ödeme Kuruluşu | Ödeme işlemlerinin gerçekleştirilmesi | Sözleşmenin ifası |
| Bulut altyapı sağlayıcıları (Almanya'da bulunan sunucular) | Veri depolama ve işleme | Sözleşmenin ifası |
| Cloudflare Inc. | İçerik dağıtımı ve güvenlik hizmetleri | Meşru menfaat |
| E-posta hizmet sağlayıcısı | Bildirim ve iletişim | Sözleşmenin ifası |
| NetGSM (SMS gönderimi) | SMS bildirimleri | Açık rıza |
| Yetkili kamu kurum ve kuruluşları | Yasal yükümlülük | Kanuni zorunluluk |
| Sentry (hata izleme) | Teknik hata tespiti | Meşru menfaat |
| Google Analytics / Meta Pixel | Anonim kullanım analizi | Açık rıza |

**Yurt dışına aktarım:** Sunucularımız Almanya'da (AB/GDPR uyumlu) bulunmaktadır. Cloudflare ve Sentry gibi üçüncü taraf hizmetler ABD merkezlidir; bu hizmetlere aktarım KVKK'nın 9. maddesinde öngörülen güvencelerle (standart sözleşme vb.) yapılmaktadır.

---

## 5. Kişisel Veri İşlemenin Hukuki Sebepleri

KVKK'nın 5. maddesi uyarınca kişisel verileriniz aşağıdaki hukuki sebeplere dayanılarak işlenmektedir:

- **Açık rıza:** Pazarlama iletişimleri, çerez kullanımı, anonim analiz.
- **Sözleşmenin kurulması veya ifası:** Hesap oluşturma, abonelik yönetimi, hizmet sunumu.
- **Yasal yükümlülük:** Vergi, muhasebe ve diğer mevzuat gereklilikleri.
- **Meşru menfaat:** Platform güvenliği, hata izleme, hizmet kalitesinin artırılması.
- **Bir hakkın tesisi, kullanılması veya korunması:** Hukuki uyuşmazlıklarda delil olarak kullanım.

---

## 6. Kişisel Verilerin Saklama Süresi

| Veri Kategorisi | Saklama Süresi |
|-----------------|----------------|
| Hesap bilgileri | Hesap aktif olduğu sürece + hesap silme talebinden itibaren 30 gün |
| Fatura ve ödeme bilgileri | Yasal zorunluluk gereği 10 yıl (VUK md. 253) |
| Kullanım günlükleri | 2 yıl |
| Pazarlama izinleri | Rızanın geri çekilmesine kadar |
| Destek talepleri | 3 yıl |

Saklama süresi dolan veriler, periyodik imha süreleri içinde silinir, yok edilir veya anonim hâle getirilir.

---

## 7. İlgili Kişinin Hakları

KVKK'nın 11. maddesi uyarınca aşağıdaki haklara sahipsiniz:

1. Kişisel verilerinizin işlenip işlenmediğini öğrenme,
2. Kişisel verileriniz işlenmişse buna ilişkin bilgi talep etme,
3. Kişisel verilerinizin işlenme amacını ve bunların amacına uygun kullanılıp kullanılmadığını öğrenme,
4. Yurt içinde veya yurt dışında kişisel verilerinizin aktarıldığı üçüncü kişileri bilme,
5. Kişisel verilerinizin eksik veya yanlış işlenmiş olması hâlinde bunların düzeltilmesini isteme,
6. KVKK'nın 7. maddesindeki şartlar çerçevesinde kişisel verilerinizin silinmesini veya yok edilmesini isteme,
7. (5) ve (6) numaralı işlemlerin, kişisel verilerinizin aktarıldığı üçüncü kişilere bildirilmesini isteme,
8. İşlenen verilerinizin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme,
9. Kişisel verilerinizin kanuna aykırı olarak işlenmesi sebebiyle zarara uğramanız hâlinde zararın giderilmesini talep etme.

**Başvuru yöntemi:** Başvurunuzu contact@hummytummy.com adresine kimliğinizi doğrulayacak bilgilerle yazılı olarak ya da yukarıdaki adrese posta yoluyla iletebilirsiniz. Başvurunuz en geç 30 gün içinde ücretsiz olarak sonuçlandırılır.

---

## 8. Çerezler ve İzleme Teknolojileri

Platformumuzda aşağıdaki çerez türleri kullanılmaktadır:

- **Zorunlu çerezler:** Oturum yönetimi, güvenlik, dil tercihi (rıza gerekmez).
- **Performans çerezleri:** Sayfa yüklenme süresi, hata izleme (Sentry).
- **Analitik çerezler:** Google Analytics, anonim kullanım istatistikleri (rıza gerektirir).
- **Pazarlama çerezleri:** Meta Pixel, TikTok Pixel (rıza gerektirir).

Çerez tercihlerinizi tarayıcı ayarlarından veya platform içindeki çerez yönetim panelinden değiştirebilirsiniz.

---

## 9. Veri Güvenliği Önlemleri

Kişisel verilerinizin güvenliğini sağlamak için aşağıdaki önlemler alınmaktadır:

- SSL/TLS şifreleme (aktarım hâlindeki veriler)
- Şifrelenmiş yedekleme ve felaket kurtarma planı
- İki aşamalı kimlik doğrulama (2FA)
- Rol tabanlı erişim kontrolü (RBAC)
- Güvenlik duvarı ve DDoS koruması (Cloudflare)
- Düzenli güvenlik güncellemeleri ve erişim kayıtlarının izlenmesi

---

## 10. Değişiklikler

İşbu aydınlatma metni, mevzuat değişiklikleri veya platform güncellemeleri doğrultusunda güncellenebilir. Önemli değişiklikler e-posta ve platform içi bildirimle duyurulur.

---

*Bu metin 6698 sayılı KVKK ve ilgili ikincil mevzuat kapsamında hazırlanmıştır.*
$kvkk_body$, NOW(), true, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'KVKK' AND locale = 'tr' AND version = '3.0');

-- DISTANCE_SALES -> 3.0
UPDATE legal_documents SET "isCurrent" = false, "updatedAt" = NOW()
 WHERE kind = 'DISTANCE_SALES' AND locale = 'tr' AND "isCurrent" = true
   AND NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'DISTANCE_SALES' AND locale = 'tr' AND version = '3.0');
INSERT INTO legal_documents (id, kind, version, locale, title, "bodyMarkdown", "effectiveAt", "isCurrent", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'DISTANCE_SALES', '3.0', 'tr', 'Mesafeli Satış Sözleşmesi', $ds_body$
# Mesafeli Satış Sözleşmesi

## HummyTummy — Mesafeli Hizmet Satış Sözleşmesi

**Son Güncelleme:** 9 Aralık 2026 | **Sürüm:** 3.0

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
- Abonelikler aylık veya yıllık olarak faturalanır. Yıllık ödemede indirim uygulanabilir.
- Fiyat değişiklikleri mevcut abonelik dönemini etkilemez; bir sonraki dönemin başından itibaren geçerli olur ve en az 30 gün önce bildirilir.

### 4.2 Ödeme Yöntemleri
- **Kredi/Banka Kartı:** PayTR güvenli ödeme altyapısı üzerinden (3D Secure destekli). Kart bilgileri Satıcı tarafından saklanmaz.
- **Banka Havalesi/EFT:** Ödeme ekranında gösterilen hesaba, dekonttaki referans numarası ile.

### 4.3 Otomatik Yenileme
Abonelikler, iptal edilmediği sürece her dönem sonunda otomatik olarak yenilenir. Yenileme tarihinden en az 7 gün önce bildirim yapılır.

### 4.4 Başarısız Ödeme
Ödeme başarısız olursa 3 gün içinde yeniden denenir. 3 başarısız denemeden sonra abonelik askıya alınır; 14 gün içinde ödeme yapılmazsa hesap sınırlandırılır.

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
- **Ücretsiz deneme süresi** (varsa) içinde iptal edilebilir.
- Deneme süresi içinde herhangi bir ücret alınmaz.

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
WHERE NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'DISTANCE_SALES' AND locale = 'tr' AND version = '3.0');

-- REFUND_POLICY -> 3.0
UPDATE legal_documents SET "isCurrent" = false, "updatedAt" = NOW()
 WHERE kind = 'REFUND_POLICY' AND locale = 'tr' AND "isCurrent" = true
   AND NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'REFUND_POLICY' AND locale = 'tr' AND version = '3.0');
INSERT INTO legal_documents (id, kind, version, locale, title, "bodyMarkdown", "effectiveAt", "isCurrent", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'REFUND_POLICY', '3.0', 'tr', 'İade Politikası ve 14 Gün Cayma Hakkı', $refund_body$
# İade Politikası ve 14 Gün Cayma Hakkı

## HummyTummy — İade, İptal ve Cayma Hakkı Politikası

**Son Güncelleme:** 9 Aralık 2026 | **Sürüm:** 3.0

Bu politika, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği kapsamında, HummyTummy platformundan satın alınan hizmet ve ürünlerin iadesi, iptali ve cayma hakkının kullanımına ilişkin esasları belirler.

**Satıcı:** Beyza Uçar (şahıs işletmesi, HummyTummy markası ile faaliyet gösterir) — Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1 Ereğli / Konya — Ereğli Vergi Dairesi, VKN 8841014310 — contact@hummytummy.com — +90 850 840 73 03

---

## 1. ABONELİK İPTALİ VE İADE

### 1.1 Ücretsiz Deneme Süresi
- Bazı paketlerde sunulan ücretsiz deneme süresi içinde herhangi bir ücret alınmaz.
- Deneme süresi sonunda abonelik otomatik olarak başlar. Deneme süresi içinde iptal ederseniz hiçbir ücret yansıtılmaz.
- Deneme süresi bilgisi, paket seçimi sırasında açıkça belirtilir.

### 1.2 Aylık Abonelik İptali
- Aylık aboneliğinizi istediğiniz zaman iptal edebilirsiniz.
- İptal, mevcut faturalama döneminin sonunda geçerli olur. Dönem sonuna kadar hizmetten yararlanmaya devam edersiniz.
- **Kısmi iade yapılmaz:** Kullanılmayan gün sayısına göre geri ödeme yapılmaz.
- İptal için Ayarlar > Abonelik ekranındaki "Aboneliği İptal Et" düğmesini kullanabilir veya contact@hummytummy.com adresine yazabilirsiniz.

### 1.3 Yıllık Abonelik İptali
- Yıllık abonelik dönem sonunda otomatik olarak yenilenir.
- Yenileme tarihinden en az **7 gün önce** iptal ederseniz yenileme gerçekleşmez.
- Yıllık abonelik dönem ortasında iptal edilirse hizmet dönem sonuna kadar devam eder.
- **Yıllık abonelikte iade:** İlk 30 gün içinde iptal edilirse kullanılmayan aylara karşılık gelen tutar iade edilir. 30 günden sonra iade yapılmaz.

### 1.4 Paket Değişikliği (Yükseltme / Düşürme)
- **Yükseltme:** Fiyat farkı hemen faturalanır, yeni özellikler hemen etkinleşir.
- **Düşürme:** Mevcut dönemin sonunda geçerli olur. Paket sınırları aşılmışsa (örneğin masa sayısı), düşürmeden önce fazla kayıtların düzenlenmesi gerekir.

---

## 2. YAZILIM EKLENTİSİ İADESİ

### 2.1 Aylık Faturalanan Eklentiler
- Eklentiler istediğiniz zaman iptal edilebilir.
- İptal, mevcut faturalama döneminin sonunda geçerli olur.
- Kısmi iade yapılmaz.

### 2.2 Eklentinin Çalışmaması
- Satın alınan eklenti teknik bir nedenle çalışmıyor veya tanıtıldığı şekilde hizmet vermiyorsa, **7 gün içinde** contact@hummytummy.com adresine başvurarak tam iade talep edebilirsiniz.
- Teknik inceleme sonucunda sorun doğrulanırsa eklenti bedeli 5 iş günü içinde iade edilir.

---

## 3. DONANIM ÜRÜNLERİNDE İADE VE CAYMA HAKKI

### 3.1 14 Gün Cayma Hakkı
6502 sayılı Kanun'un 48. maddesi uyarınca:

- Donanım ürünlerini teslim tarihinden itibaren **14 takvim günü** içinde hiçbir gerekçe göstermeden iade edebilirsiniz.
- Cayma hakkınızı kullanmak için contact@hummytummy.com adresine yazılı bildirimde bulunmanız yeterlidir.

### 3.2 İade Koşulları
Cayma hakkının geçerli olması için:

- Ürün **orijinal ambalajında** olmalıdır.
- Ürün **kullanılmamış, hasar görmemiş ve eksiksiz** olmalıdır (aksesuar, kılavuz, kablo dahil).
- Koruyucu film/bant çıkarılmamış olmalıdır (çevre birimleri için).
- İade formu doldurulmuş olmalıdır.

### 3.3 İade Süreci

| Adım | İşlem | Süre |
|------|-------|------|
| 1 | contact@hummytummy.com adresine iade talebinin gönderilmesi | - |
| 2 | Onay ve iade talimatlarının size gönderilmesi | 1 iş günü |
| 3 | Ürünün kargo ile gönderilmesi | 3 iş günü (Alıcı tarafından) |
| 4 | Ürünün teslim alınması ve incelenmesi | 2 iş günü |
| 5 | İade tutarının ödenmesi | 14 takvim günü (cayma bildiriminden itibaren) |

### 3.4 İade Kargo Ücreti
- **Normal cayma hakkı kullanımı:** İade kargo ücreti Alıcıya aittir.
- **Kusurlu/hasarlı ürün:** Kargo ücretini Satıcı karşılar.
- **Yanlış ürün gönderimi:** Kargo ücretini Satıcı karşılar.

### 3.5 İade Tutarının Ödenmesi
- Kredi kartıyla yapılan ödemelerde iade aynı karta yapılır. Bankanın işlem süresi 2–10 iş günü sürebilir.
- Banka havalesiyle yapılan ödemelerde iade IBAN üzerinden yapılır (5 iş günü).

### 3.6 Cayma Hakkının Kullanılamadığı Durumlar

Aşağıdaki durumlarda cayma hakkı kullanılamaz:

- **Kişiselleştirilen ürünler:** İşletmeye özel yapılandırılmış veya üzerine yazılım yüklenmiş cihazlar.
- **Ambalajı açılmış sarf malzemeleri:** Termal rulo, etiket rulosu vb.
- **Fiziksel hasar:** Alıcı kaynaklı fiziksel hasar görmüş ürünler.
- **Dijital hizmetler:** İfasına Alıcının onayıyla başlanmış SaaS abonelikleri ve yazılım eklentileri.

---

## 4. KUSURLU ÜRÜN VE GARANTİ KAPSAMINDA İADE

### 4.1 Üretim Hatası
- Garanti süresi içinde ortaya çıkan üretim hataları için ücretsiz onarım veya değişim yapılır.
- Başvuru: contact@hummytummy.com veya platform içi destek.
- Kusur incelemesi 5 iş günü içinde tamamlanır.

### 4.2 Kargo Hasarı
- Teslim aldığınız ürün kargoda hasar görmüşse kargo şirketine tutanak tutturun.
- 24 saat içinde fotoğrafla birlikte contact@hummytummy.com adresine bildirin.
- Hasarlı ürün ücretsiz olarak değiştirilir.

---

## 5. İPTAL VE İADE TALEP KANALLARI

| Kanal | Bilgi |
|-------|-------|
| E-posta | contact@hummytummy.com |
| Telefon | +90 850 840 73 03 |
| Platform içi | Ayarlar > Destek |

Talepleriniz en geç **1 iş günü** içinde yanıtlanır.

---

## 6. ÖNEMLİ NOTLAR

- Satıcı, işbu politikayı **30 gün önceden bildirerek** güncelleyebilir.
- İade ve cayma hakkı işlemleri 6502 sayılı Kanun ve Mesafeli Sözleşmeler Yönetmeliği hükümlerine tabidir.
- Uyuşmazlık hâlinde Tüketici Hakem Heyetleri ve Tüketici Mahkemeleri yetkilidir.
- **Kurumsal müşteriler (B2B):** Ticari veya mesleki amaçla yapılan alımlarda 6502 sayılı Kanun'un cayma hakkı hükümleri uygulanmaz; bu alımlar Türk Ticaret Kanunu ve Türk Borçlar Kanunu hükümlerine tabidir.

---

*Bu politika 6502 sayılı Tüketicinin Korunması Hakkında Kanun, Mesafeli Sözleşmeler Yönetmeliği ve ilgili mevzuat kapsamında hazırlanmıştır.*
$refund_body$, NOW(), true, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM legal_documents WHERE kind = 'REFUND_POLICY' AND locale = 'tr' AND version = '3.0');

COMMIT;
