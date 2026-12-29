/**
 * The privacy policy linked from the Google sign-in screen and the app
 * stores. Both require it to match what the product really does: when a new
 * kind of data, permission or outside service is added, add it here too, in
 * both languages, and move the date.
 */
export const PRIVACY_UPDATED = { tr: '29 Aralık 2026', en: '29 December 2026' };

export const PRIVACY_POLICY = {
  tr: `
## 1. Biz kimiz

HummyTummy, restoran ve kafeler için bulut tabanlı bir yönetim sistemidir. Bu politika hummytummy.com sitesini, yönetim panelini, QR menüyü ve HummyTummy telefon uygulamasını (iOS ve Android) kapsar.

**Veri sorumlusu:** Beyza Uçar (şahıs işletmesi, HummyTummy markası ile faaliyet gösterir), Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1 Ereğli / Konya

Bir restoranın kendi misafirleri hakkında HummyTummy'ye girdiği veya QR menü üzerinden topladığı verilerde veri sorumlusu o restorandır; biz bu verileri restoran adına işleriz. Türkiye'deki haklarınız ve hukuki sebepler [KVKK Aydınlatma Metni](/legal/kvkk)'nde ayrıntılı olarak yer alır.

## 2. Topladığımız veriler

- **Hesap bilgileri:** Ad, soyad, e-posta adresi, telefon numarası ve şifrenizin geri döndürülemez biçimde saklanan özeti.
- **İşletme bilgileri:** Restoran ve şube bilgileri, menü, ürün fotoğrafları, masalar, siparişler, ödemeler, stok ve personel kayıtları, fatura bilgileri.
- **Misafir bilgileri:** Siparişte, rezervasyonda, paket serviste veya sadakat programında verilen ad, telefon, e-posta ve teslimat adresi.
- **Teknik bilgiler:** IP adresi, tarayıcı ve cihaz türü, işletim sistemi, oturum ve hata kayıtları.
- **Site ziyaret istatistikleri:** Açılan sayfa, cihaz ve tarayıcı türü, IP adresinden bulunan yaklaşık şehir. IP adresi bu kayıtta açık olarak değil, geri döndürülemeyen bir özet olarak tutulur.
- **Konum:** Yalnızca siz izin verirseniz; şubenizi haritada işaretlemek, masadan verilen siparişin restorandan geldiğini doğrulamak veya teslimat adresini bulmak için. Arka planda konum toplamayız.

## 3. Google ile giriş

Google ile giriş yaptığınızda Google bize adınızı, soyadınızı, e-posta adresinizi ve Google hesap numaranızı iletir. Bu bilgileri yalnızca hesabınızı açmak, sizi tanımak ve giriş yapmanızı sağlamak için kullanırız.

- Gmail, Takvim, Drive veya kişileriniz gibi başka hiçbir Google verisine erişmeyiz.
- Google'dan aldığımız bilgileri satmayız, reklam için kullanmayız ve yapay zekâ modeli eğitmek için kullanmayız.
- Erişimi [Google hesabınızın bağlantılar sayfasından](https://myaccount.google.com/connections) istediğiniz zaman kaldırabilirsiniz. HummyTummy hesabınızın da silinmesi için 9. bölüme bakın.

## 4. Telefon uygulaması

Uygulama, panelle aynı hesabı ve aynı verileri kullanır. Aşağıdaki izinleri yalnızca ilgili özelliği kullandığınızda ister; vermezseniz uygulamanın geri kalanı çalışmaya devam eder.

- **Bildirimler:** Yeni sipariş ve çağrıları haber vermek için. Bunun için telefonunuza ait bildirim anahtarı saklanır.
- **Kamera ve fotoğraflar:** Menünüze ürün fotoğrafı eklemek için.
- **Konum:** Şubenizin yerini haritada işaretlemek için.
- **Bluetooth ve yerel ağ:** Fiş yazıcınıza bağlanmak için.

Uygulamada reklam yoktur ve sizi başka uygulama veya sitelerde izlemeyiz.

## 5. Verileri ne için kullanıyoruz

- Hizmeti sunmak, hesabınızı ve paketinizi yönetmek
- Ödemeleri almak, fatura düzenlemek ve yasal yükümlülükleri yerine getirmek
- Destek vermek, hizmetle ilgili önemli bilgileri iletmek
- Hataları bulmak, güvenliği sağlamak ve hizmeti geliştirmek
- İzin verdiyseniz kampanya ve yenilikleri duyurmak

Kişisel verilerinizi satmayız.

## 6. Verileri kimlerle paylaşıyoruz

Verileri yalnızca hizmetin çalışması için gereken sağlayıcılarla ve gerektiği kadar paylaşırız:

| Kim | Ne için |
| --- | --- |
| Almanya'daki sunucu sağlayıcımız | Barındırma ve veri depolama |
| Cloudflare | Sitenin hızlı ve güvenli açılması |
| PayTR | Bize yaptığınız paket, ek ve kontör ödemeleri |
| Restoranın kendi ödeme kuruluşu veya bankası | Misafirin masadan yaptığı kart ödemesi; ödeme doğrudan restoranın hesabına geçer |
| E-posta ve SMS sağlayıcıları | Bildirim ve doğrulama mesajları |
| WhatsApp (Meta) | Yalnızca bize WhatsApp'tan yazarsanız: destek yazışması |
| Sentry | Hata tespiti; hata anındaki ekran kaydında yazılar ve görseller gizlenir |
| Apple ve Google | Telefon bildirimlerinin iletilmesi, Google ile giriş |
| ip-api.com | Site istatistikleri için IP adresinden yaklaşık şehrin bulunması |
| Yapay zekâ sağlayıcıları (Anthropic, fal.ai, Meshy) | Yalnızca restoran bu özelliği kullandığında: menü aktarma, menü çevirisi, ürün görseli |
| Restoranın bağladığı hizmetler | Teslimat platformu, e-Fatura entegratörü, yazarkasa gibi bağlantıları restoran kendisi açar |
| Restoranın bağladığı yapay zekâ asistanı (Claude, ChatGPT gibi) | Yalnızca yönetici veya müdür izin verirse: satış, sipariş, menü, stok, rezervasyon, gider ve ekip bilgileri; misafirlerin adı görünebilir, telefon, e-posta ve adresi gönderilmez. Bağlantı Ayarlar'dan istenen an kesilir |
| Yetkili kamu kurumları | Yasa gerektirdiğinde |

Kart numaranız ve güvenlik kodunuz bizim sunucularımızda saklanmaz. Sağlayıcıların bir kısmı Türkiye dışındadır.

## 7. Çerezler ve tarayıcıda saklanan bilgiler

Oturumunuzu açık tutan zorunlu bir çerez kullanırız. Dil, sepet ve ekran tercihleri gibi bilgiler tarayıcınızda saklanır. Google Analytics, Meta Pixel gibi reklam veya izleme çerezleri kullanmıyoruz.

## 8. Güvenlik ve saklama süresi

Veriler aktarılırken şifrelenir, entegrasyon anahtarları şifreli saklanır, erişim yetkiye göre sınırlanır. Hiçbir sistem tamamen risksiz değildir; bir sorun fark ederseniz bize yazın.

- **Hesap bilgileri:** Hesabınız açık olduğu sürece ve silme talebinizden sonra en fazla 30 gün
- **Fatura ve ödeme kayıtları:** Vergi mevzuatı gereği 10 yıl
- **Kullanım kayıtları:** 2 yıl
- **Destek yazışmaları:** 3 yıl

## 9. Hesabınızı ve verilerinizi silme

- **Panelden veya uygulamadan:** İşletme yöneticisi, Ayarlar > Hesap ve veriler sayfasından bütün verileri indirebilir ve hesabın kapatılmasını isteyebilir.
- **E-posta ile:** Hesabınızda kayıtlı adresten contact@hummytummy.com adresine "Hesabımı silin" yazmanız yeterlidir. Uygulamanın yüklü olması gerekmez.

Talebiniz en geç 30 gün içinde ücretsiz sonuçlandırılır. Hesap, işletme ve misafir verileri silinir; yalnızca yasanın saklamamızı zorunlu kıldığı fatura ve ödeme kayıtları süresi dolana kadar tutulur.

Bir restoranın misafiriyseniz talebinizi doğrudan restorana iletebilirsiniz. Bize yazarsanız ilgili restorana yönlendiririz.

## 10. Haklarınız

Verilerinize erişmeyi, düzeltilmesini, silinmesini, aktarılmasını ve işlenmesinin kısıtlanmasını isteyebilir, işlenmesine itiraz edebilir ve verdiğiniz izinleri geri çekebilirsiniz. Yanıtımızdan memnun kalmazsanız Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsiniz.

## 11. Çocuklar

HummyTummy işletmeler içindir ve 18 yaşın altındakilere yönelik değildir. 18 yaşın altındaki kişilerden bilerek hesap bilgisi toplamayız.

## 12. Değişiklikler

Bu politikayı değiştirdiğimizde yeni metni bu sayfada yayınlar ve yukarıdaki tarihi güncelleriz. Önemli değişiklikleri hesap sahiplerine ayrıca bildiririz.

## 13. Bize ulaşın

**E-posta:** contact@hummytummy.com

**Telefon:** +90 850 303 38 77

**Web sitesi:** https://hummytummy.com
`,
  en: `
## 1. Who we are

HummyTummy is a cloud-based management system for restaurants and cafes. This policy covers the hummytummy.com website, the management panel, the QR menu and the HummyTummy phone app (iOS and Android).

**Data controller:** Beyza Uçar (sole proprietorship trading as HummyTummy), Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1 Ereğli / Konya, Türkiye

For data a restaurant enters about its own guests, or collects through its QR menu, that restaurant is the data controller and we process the data on its behalf. Your rights and the legal grounds under Turkish law are set out in the [KVKK notice](/legal/kvkk) (in Turkish).

## 2. Data we collect

- **Account data:** First name, last name, email address, phone number, and an irreversible hash of your password.
- **Business data:** Restaurant and branch details, menu, product photos, tables, orders, payments, stock and staff records, billing details.
- **Guest data:** Name, phone, email and delivery address given with an order, a reservation, a delivery or a loyalty programme.
- **Technical data:** IP address, browser and device type, operating system, session and error logs.
- **Site visit statistics:** Page opened, device and browser type, and the approximate city found from the IP address. In this record the IP address is kept as an irreversible hash, not in the clear.
- **Location:** Only if you allow it, to mark your branch on the map, to check that a table order comes from the restaurant, or to find a delivery address. We do not collect location in the background.

## 3. Signing in with Google

When you sign in with Google, Google sends us your first name, last name, email address and Google account ID. We use them only to create your account, recognise you and sign you in.

- We do not access any other Google data, such as Gmail, Calendar, Drive or your contacts.
- We do not sell the information we receive from Google, use it for advertising, or use it to train AI models.
- You can remove access at any time from [your Google Account's connections page](https://myaccount.google.com/connections). To have your HummyTummy account deleted as well, see section 9.

## 4. The phone app

The app uses the same account and the same data as the panel. It asks for the permissions below only when you use the feature that needs them; if you refuse, the rest of the app keeps working.

- **Notifications:** To tell you about new orders and calls. A notification token for your phone is stored for this.
- **Camera and photos:** To add product photos to your menu.
- **Location:** To mark your branch on the map.
- **Bluetooth and local network:** To connect to your receipt printer.

The app has no ads, and we do not track you across other apps or websites.

## 5. What we use data for

- Providing the service and managing your account and package
- Taking payments, issuing invoices and meeting legal obligations
- Giving support and sending important service messages
- Finding errors, keeping the service secure and improving it
- Announcing offers and news, if you have agreed to it

We do not sell your personal data.

## 6. Who we share data with

We share data only with the providers the service needs to run, and only as much as needed:

| Who | What for |
| --- | --- |
| Our server provider in Germany | Hosting and data storage |
| Cloudflare | Fast and secure delivery of the site |
| PayTR | The package, add-on and credit payments you make to us |
| The restaurant's own payment provider or bank | A guest's card payment at the table; the money goes straight to the restaurant |
| Email and SMS providers | Notification and verification messages |
| WhatsApp (Meta) | Only if you write to us on WhatsApp: the support conversation |
| Sentry | Finding errors; text and images are hidden in the screen recording made when an error happens |
| Apple and Google | Delivering phone notifications, signing in with Google |
| ip-api.com | Finding the approximate city from an IP address for site statistics |
| AI providers (Anthropic, fal.ai, Meshy) | Only when the restaurant uses the feature: menu import, menu translation, product images |
| Services the restaurant connects | Delivery platforms, e-invoice providers and cash registers are connected by the restaurant itself |
| The AI assistant the restaurant connects (such as Claude or ChatGPT) | Only if an admin or manager allows it: sales, orders, menu, stock, reservations, expenses and team information; guests' names may appear, their phone, email and address are not sent. The connection can be cut at any time in Settings |
| Public authorities | When the law requires it |

Your card number and security code are never stored on our servers. Some of these providers are outside Türkiye.

## 7. Cookies and data stored in your browser

We use one essential cookie that keeps you signed in. Preferences such as language, basket and screen settings are stored in your browser. We do not use advertising or tracking cookies such as Google Analytics or Meta Pixel.

## 8. Security and how long we keep data

Data is encrypted in transit, integration keys are stored encrypted, and access is limited by role. No system is entirely free of risk; if you notice a problem, write to us.

- **Account data:** While your account is open, and at most 30 days after you ask for deletion
- **Invoice and payment records:** 10 years, as tax law requires
- **Usage logs:** 2 years
- **Support messages:** 3 years

## 9. Deleting your account and data

- **In the panel or the app:** The business administrator can download all data and ask for the account to be closed from Settings > Account and data.
- **By email:** Write "Delete my account" to contact@hummytummy.com from the address on your account. You do not need to have the app installed.

We complete your request free of charge within 30 days. Account, business and guest data is deleted; only the invoice and payment records we are legally required to keep stay until their period ends.

If you are a guest of a restaurant, you can send your request directly to the restaurant. If you write to us, we pass it on.

## 10. Your rights

You can ask to access, correct, delete or transfer your data or to restrict its processing, object to its processing, and withdraw any consent you gave. If you are not satisfied with our answer, you can complain to your data protection authority.

## 11. Children

HummyTummy is for businesses and is not directed at anyone under 18. We do not knowingly collect account data from anyone under 18.

## 12. Changes

When we change this policy we publish the new text on this page and update the date above. We also notify account holders of important changes.

## 13. Contact us

**Email:** contact@hummytummy.com

**Phone:** +90 850 303 38 77

**Website:** https://hummytummy.com
`,
};
