/**
 * Deep-dive copy for /tr/ozellikler/<slug>, ported from the client-rendered SPA.
 *
 * This text was written and honesty-checked for the app at
 * frontend/src/marketing/data/moduleContent.generated.ts, where it sat behind a
 * React router: hummytummy.com returned the same 5,392-byte shell for
 * /ozellikler and for every other path, and no major AI crawler executes
 * JavaScript. Roughly 16,000 words of Turkish product copy were therefore
 * invisible to every search engine and every answer engine.
 *
 * Turkish-only, deliberately: machine-translating this volume would ship thin
 * copy in four more languages and do net harm. hreflang advertises tr alone.
 *
 * Kept as data rather than in the i18n catalogs so five-locale parity does not
 * force exactly that translation. claims-check.mjs scans this directory, so the
 * copy is held to the same standard as everything else on the site.
 */

export interface ContentBlock {
  title: string;
  body: string;
  bullets: string[];
}

export interface HowStep {
  title: string;
  body: string;
}

export interface ModuleCopy {
  hero: { eyebrow: string; title: string; subtitle: string };
  intro: string;
  blocks: ContentBlock[];
  how: { heading: string; steps: HowStep[] };
  advantages: string[];
  faq: { q: string; a: string }[];
  ctaTitle: string;
}

export const MODULE_CONTENT: Record<string, ModuleCopy> = {
  "qr-menu": {
    hero: {
      eyebrow: "QR Menü",
      title: "Kağıt menü masrafına elveda, temassız siparişe merhaba",
      subtitle:
        "Misafiriniz masadaki karekodu telefonuyla okutsun; menünüz saniyeler içinde tarayıcıda açılsın. Kategorilere göz atsın, ürün detaylarını incelesin, sepetini oluşturup siparişini versin — hiçbir uygulama indirmeden.",
    },
    intro:
      "HummyTummy QR Menü, restoran ve kafenizin menüsünü misafirinizin cebine taşır. Masaya yerleştirdiğiniz karekod okutulduğunda menü telefonun tarayıcısında açılır; kategoriler, güncel fiyatlar, ürün görselleri, açıklamalar ve porsiyon bilgileri tertemiz bir düzende karşılarına gelir. Bir üründe fiyatı değiştirdiğinizde, yeni bir tabak eklediğinizde ya da bir kampanya başlattığınızda değişiklik o an menüye yansır — matbaaya gitmeden, tek bir sayfayı bile yeniden bastırmadan. Misafir aynı ekrandan sepetini oluşturur, siparişini gönderir, dilerse garson çağırır veya hesabını ister. Sizin için bu; azalan kağıt masrafı, hızlanan servis ve her masada daima güncel bir menü demektir.",
    blocks: [
      {
        title: "Her zaman güncel, sıfır baskı maliyeti",
        body: "Basılı menünün en büyük derdi, her küçük değişiklikte yeniden matbaaya gitme zorunluluğudur. QR Menü'de menünüz baştan sona dijitaldir: bir ürünün fiyatını güncellediğinizde, stoğu biten bir tabağı gizlediğinizde ya da yeni bir kampanya tanımladığınızda değişiklik o anda masadaki misafirin ekranına düşer. Sezon menüleri, günün yemeği veya hafta sonu kampanyaları arasında baskı maliyeti ödemeden, saniyeler içinde geçiş yaparsınız; menünüz her masada aynı ve daima günceldir.",
        bullets: [
          "Fiyat, ürün ve kampanya değişiklikleri anında tüm masalara yansır",
          "Kağıt menü baskı ve yeniden baskı masrafı tamamen ortadan kalkar",
          "Stoğu biten ürünü tek dokunuşla menüden gizleyin, yanlış siparişi önleyin",
          "Menü her masada eş zamanlı; yıpranmış, eksik ya da eski fiyatlı kart kalmaz",
        ],
      },
      {
        title: "5 dilde arayüz ve zengin ürün tanıtımı",
        body: "Menü arayüzü Türkçe, İngilizce, Rusça, Özbekçe ve sağdan-sola yazım destekli Arapça olmak üzere beş dilde sunulur; turistik bölgelerdeki işletmelerde misafir kendi dilinde rahatça gezinir. Her ürüne yüksek çözünürlüklü görsel, açıklama ve porsiyon bilgisi ekleyebilir; marka renginiz, yazı tipiniz ve logonuzla menüyü işletmenize özel bir görünüme kavuşturabilirsiniz. Ürün adlarını ve açıklamalarını hangi dilde göstermek isterseniz o metni siz girersiniz.",
        bullets: [
          "Arayüz 5 dilde: Türkçe, İngilizce, Rusça, Özbekçe ve Arapça (RTL desteğiyle)",
          "Ürün başına yüksek çözünürlüklü görsel, açıklama ve porsiyon bilgisi",
          "Marka rengi, yazı tipi, logo ve ızgara/liste/kompakt düzen seçenekleri",
          "Görsel, açıklama ve fiyat gösterimini ürün bazında açıp kapatma",
        ],
      },
      {
        title: "Masadan sipariş, garson çağrısı ve hesap isteme",
        body: "QR Menü yalnızca dijital bir liste değil; misafirin masasından hizmet aldığı temassız bir kanaldır. Misafir beğendiği ürünleri sepete ekler ve siparişini gönderir; sipariş anında sisteminize düşer ve mutfak ekranınızda görünür. Aynı ekrandan garson çağırabilir ya da hesabını isteyebilir — personelinizi el kaldırıp beklemeden doğru masaya yönlendirir. Masaya özel karekodlar sayesinde her sipariş, hangi masadan geldiği belli olacak şekilde otomatik işaretlenir.",
        bullets: [
          "Sepet oluşturma ve tek dokunuşla sipariş gönderme",
          "Menü ekranından garson çağırma ve hesap isteme talebi",
          "Masaya özel karekodla siparişin geldiği masayı otomatik eşleştirme",
          "Gelen siparişler sisteminize ve mutfak ekranınıza anında düşer",
        ],
      },
    ],
    how: {
      heading: "QR Menü nasıl çalışır?",
      steps: [
        {
          title: "Menünüzü hazırlayın",
          body: "Kategorilerinizi, ürünlerinizi, fiyatlarınızı, görsellerinizi ve açıklamalarınızı panelden girin. Renk, logo ve düzen ayarlarıyla menüyü markanıza uygun hale getirin.",
        },
        {
          title: "Karekodu masaya yerleştirin",
          body: "İşletmeniz için tek bir genel karekod ya da her masaya özel karekodlar oluşturun; çıktısını alıp sticker, masa ayaklığı veya kart olarak yerleştirin.",
        },
        {
          title: "Misafir okutur ve gezinir",
          body: "Misafir karekodu telefonunun kamerasıyla okutur; menü uygulama indirmeden tarayıcıda açılır. Kendi dilinde kategorilere bakar, ürün detaylarını görür ve sepetini oluşturur.",
        },
        {
          title: "Sipariş ve hizmet talebi düşer",
          body: "Misafir siparişini gönderir; sipariş sisteminize ve mutfak ekranınıza düşer. Garson çağrısı veya hesap talebi de aynı anda personelinize iletilir.",
        },
      ],
    },
    advantages: [
      "Uygulama indirme yok; karekodu okutan her misafir saniyeler içinde menüye ulaşır",
      "Kağıt menü baskı ve güncelleme masrafını tamamen ortadan kaldırır",
      "Fiyat, ürün ve kampanya değişiklikleri tüm masalara gerçek zamanlı yansır",
      "Turistik bölgeler için 5 dilli arayüz (Arapça RTL dahil)",
      "Masadan garson çağrısı ve hesap isteme ile daha hızlı, daha az bekleten servis",
      "Masaya özel karekodlarla sipariş-masa eşleştirmesi otomatik",
    ],
    faq: [
      {
        q: "Misafirin uygulama indirmesi gerekiyor mu?",
        a: "Hayır. Misafir yalnızca telefonunun kamerasıyla masadaki karekodu okutur; menü doğrudan tarayıcıda açılır. Hiçbir uygulama kurulumu ya da üyelik gerekmez.",
      },
      {
        q: "Menü kaç dilde görüntüleniyor?",
        a: "Menü arayüzü Türkçe, İngilizce, Rusça, Özbekçe ve Arapça (sağdan-sola) olmak üzere beş dilde sunulur. Ürün adı ve açıklamalarını ise siz girersiniz; bu içerikler otomatik çevrilmez, hangi dildeki metni göstermek isterseniz onu siz eklersiniz.",
      },
      {
        q: "Fiyat veya ürün değiştirdiğimde menüyü yeniden bastırmam gerekir mi?",
        a: "Hayır. Menü tamamen dijitaldir; panelden yaptığınız fiyat, ürün ve kampanya değişiklikleri anında masadaki menüye yansır. Baskı ya da yeniden baskı maliyeti yoktur.",
      },
      {
        q: "Misafir masadan sipariş verebilir mi, garson çağırabilir mi?",
        a: "Evet. Misafir menüden sepetini oluşturup siparişini gönderebilir; sipariş sisteminize ve mutfak ekranınıza düşer. Ayrıca aynı ekrandan garson çağırabilir veya hesabını isteyebilir.",
      },
      {
        q: "Siparişin hangi masadan geldiğini anlayabilir miyim?",
        a: "Evet. Masaya özel karekodlar oluşturduğunuzda her sipariş ilgili masayla otomatik eşleşir; böylece personeliniz doğru masaya doğru servisi yapar.",
      },
    ],
    ctaTitle: "Dakikalar içinde dijital QR menünüzü yayına alın",
  },
  "pos-odeme": {
    hero: {
      eyebrow: "POS & Ödeme",
      title: "Dokunmatik hızda satış, kuruşu kuruşuna doğru hesap",
      subtitle:
        "Siparişten ödemeye tek ekran: nakit ve kart kaydı, üç yöntemle hesap bölme, satır bazında KDV-dahil vergi ve müşterinin QR'dan restoranın kendi PayTR/iyzico hesabına online ödediği self-pay.",
    },
    intro:
      "Yoğun serviste kasa, işletmenin nabzının attığı yerdir; oradaki her saniyelik gecikme masaya, mutfağa ve müşteri memnuniyetine geri döner. HummyTummy POS & Ödeme, siparişi almaktan hesabı kapatmaya kadar tüm akışı tek bir dokunmatik ekranda toplar. Garson ürünü seçer, masayı yönetir, gerektiğinde hesabı böler ve ödemeyi kaydeder — kağıt adisyoya, hesap makinesine ya da kafadan toplama yapmaya gerek kalmadan. Nakit ile kartı ayrı ödeme yöntemleri olarak net biçimde ayırır, KDV'yi %0/%1/%10/%20 oranlarıyla satır satır doğru hesaplar ve dilerseniz müşterinin masadaki QR'dan kendi hesabını çevrimiçi ödemesine izin verirsiniz; para doğrudan sizin PayTR veya iyzico hesabınıza geçer. Sonuç: daha hızlı masa devri, daha az hesap hatası ve gün sonunda kasayla birbirini tutan rakamlar.",
    blocks: [
      {
        title: "Dokunmatik satış ekranı: siparişten ödemeye tek akış",
        body: "Servis yoğunluğunda hız her şeydir. HummyTummy'nin dokunmatik POS ekranı ürünlerinizi kategori kategori önünüze serer; masayı seçer, ürünleri büyük butonlarla eklersiniz ve aynı ekrandan ödemeye geçersiniz. Kağıt adisyo, ayrı hesap makinesi ve el yazısıyla toplam çıkarma derdi ortadan kalkar. Eklediğiniz her satır anında sisteme işlenir; böylece adisyo ve toplam her an günceldir, masaya bakan herkes aynı ve doğru hesabı görür. Masa içi, paket ve gel-al siparişlerini de aynı ekrandan ayrı ayrı yönetirsiniz.",
        bullets: [
          "Kategori ve ürünlere büyük dokunmatik butonlarla tek dokunuşta erişim",
          "Masa içi, paket veya gel-al siparişini seçip aynı ekrandan ödemeye geçiş",
          "Her ürün satırı anında kaydedilir; adisyo ve toplam sürekli güncel kalır",
          "Sipariş bazlı indirimi uygulayınca toplam otomatik yeniden hesaplanır",
        ],
      },
      {
        title: "Hesap bölme ve vergi: müşteri nasıl isterse öyle",
        body: 'Kalabalık bir masa "ayrı ayrı ödeyelim" dediğinde işler karışmasın. HummyTummy hesabı üç farklı şekilde bölmenizi sağlar: herkese eşit paylaştırma, ürün bazlı bölme (kim ne yediyse ona) veya elle girdiğiniz özel tutar. Aynı masada birden fazla ödemeyi birbirinden bağımsız kaydeder, kalan tutarı her adımda net görürsünüz. Vergi tarafında her satır KDV-dahil hesaplanır; %0, %1, %10 ve %20 oranlarını ürün bazında yönetir, toplamın içindeki KDV\'yi doğru dökümle gösterirsiniz. Nakit ve kart ödemelerini ayrı yöntemler olarak kaydettiğiniz için gün sonunda hangi tutarın nereden geldiği bellidir.',
        bullets: [
          "Üç bölme yöntemi: eşit paylaşım, ürün bazlı ve elle girilen özel tutar",
          "Satır bazında KDV-dahil vergi: %0, %1, %10 ve %20 oranları",
          "Nakit ve kartı ayrı ödeme yöntemi olarak kaydedip net döküm alma",
          "Aynı masada birden fazla ödemeyi bağımsız biçimde, kalanı görerek işleme",
        ],
      },
      {
        title: "Kasa güvenliği ve QR'dan masadan ödeme",
        body: "Para hareketinin izi kaybolmasın. Onaylı kasa çekmecesi hareketleriyle her giriş ve çıkış kayıt altına alınır; para üstü, avans ya da gider gibi hareketleri sisteme işler, gün sonu sayımını tahmine değil gerçek veriye dayandırırsınız. Dilerseniz masadan ödemeyi (self-pay) açar, müşterinin masadaki QR kodundan kendi hesabını çevrimiçi ödemesine izin verirsiniz — sıra kasada beklemez, garson tahsilat için masaya gitmek zorunda kalmaz. Bu özellik opt-in'dir: kendi PayTR veya iyzico sanal POS hesabınızı panele bağlarsınız, para doğrudan sizin hesabınıza geçer; HummyTummy paranıza dokunmaz ve komisyon almaz. Kapalıyken ödemeleri her zamanki gibi kasadan, nakit ya da kendi kart cihazınızla alırsınız.",
        bullets: [
          "Onaylı kasa çekmecesi hareketleriyle her nakit giriş/çıkışının kaydı",
          "Para üstü, avans ve gideri işleyip gün sonu sayımını gerçek veriyle karşılaştırma",
          "Masadan ödeme: müşteri masadaki QR'dan hesabını online öder, para doğrudan sizin hesabınıza geçer (opt-in)",
          "Kendi PayTR veya iyzico hesabınızın anahtarlarını girip açarsınız; HummyTummy aracılık etmez",
        ],
      },
    ],
    how: {
      heading: "POS & Ödeme nasıl çalışır?",
      steps: [
        {
          title: "Siparişi oluştur",
          body: "Masayı ya da paket/gel-al siparişini seç, dokunmatik ekrandan ürünleri ekle; her satır anında adisyoya işlenir ve toplam kendiliğinden güncellenir.",
        },
        {
          title: "Gerekirse hesabı böl",
          body: "Müşteri ayrı ödemek isterse hesabı eşit, ürün bazlı veya özel tutar olarak böl; dilersen sipariş bazlı indirimi uygula, toplam yeniden hesaplansın.",
        },
        {
          title: "Ödemeyi al",
          body: "Nakit veya kartı yöntem seçerek kaydet; kartta fiziksel tahsilatı kendi cihazından alırsın. Alternatif olarak müşteri masadaki QR'dan hesabını online ödesin; para doğrudan restoranın kendi PayTR/iyzico hesabına geçer.",
        },
        {
          title: "Kasayı ve gün sonunu takip et",
          body: "Onaylı kasa çekmecesi hareketleriyle nakit akışını izle, gün sonu sayımını gerçek verilerle karşılaştırıp açık veya fazlayı anında gör.",
        },
      ],
    },
    advantages: [
      "Dokunmatik hızda satış, sıfır kağıt adisyo",
      "Üç yöntemle esnek hesap bölme: eşit, ürün bazlı, özel tutar",
      "Satır bazında KDV-dahil doğru vergi (%0/%1/%10/%20)",
      "Onaylı kasa çekmecesiyle şeffaf ve izlenebilir nakit yönetimi",
      "Masadan ödeme ile müşteri QR'dan hesabını online öder, para doğrudan restoranın hesabına geçer (opt-in)",
      "Çoklu şubede aynı, tutarlı POS deneyimi",
    ],
    faq: [
      {
        q: "Kart ödemesini POS terminaliyle mi tahsil ediyorsunuz?",
        a: "Hayır. POS ekranı kartı bir ödeme yöntemi olarak kaydeder; fiziksel tahsilatı kendi kart/POS cihazınızdan alırsınız. Sistem üzerinden çevrimiçi tahsilat yalnızca masadan ödeme (self-pay) ile, restoranın kendi PayTR veya iyzico hesabı üzerinden yapılır.",
      },
      {
        q: "Hesabı hangi yöntemlerle bölebilirim?",
        a: "Üç yöntem sunuyoruz: herkese eşit paylaştırma, ürün bazlı bölme (kim ne aldıysa) ve elle girdiğiniz özel tutar. Aynı masada birden fazla ödemeyi bağımsız biçimde, kalan tutarı görerek kaydedebilirsiniz.",
      },
      {
        q: "KDV oranları nasıl işliyor?",
        a: "Vergi satır bazında ve KDV-dahil hesaplanır. Her ürüne %0, %1, %10 veya %20 oranını atarsınız; sistem toplamın içindeki KDV'yi doğru dökümle gösterir.",
      },
      {
        q: "Müşterinin kendi hesabını online ödemesi için ne gerekiyor?",
        a: "Self-pay, restoranın kendi sanal POS hesabıyla çalışır: PayTR veya iyzico üye işyeri hesabınızın API anahtarlarını panele girersiniz, misafirin ödemesi doğrudan sizin hesabınıza geçer. HummyTummy paraya dokunmaz, komisyon almaz; sanal POS komisyonunu kendi sağlayıcınız keser. Kapalıyken ödemeleri her zamanki gibi kasadan alırsınız.",
      },
      {
        q: "Nakit kasa hareketlerini takip edebilir miyim?",
        a: "Evet. Onaylı kasa çekmecesi hareketleriyle her giriş ve çıkışı kayıt altına alırsınız. Gün sonu sayımınızı gerçek kasa hareketleriyle karşılaştırarak açık ya da fazlayı kolayca görürsünüz.",
      },
    ],
    ctaTitle: "Kasanızı hızlandırın, hesabı müşterinize göre bölün",
  },
  "masa-siparis": {
    hero: {
      eyebrow: "Masa & Sipariş Yönetimi",
      title: "Salonun tamamı tek ekranda, her masanın durumu tek bakışta",
      subtitle:
        "Restoranınızın kat planını birebir dijitale taşıyın; boş, dolu ve rezerve masaları anlık renklerle görün, rezervasyonları tek yerden yönetin, misafirlerinizin QR menüden garson ya da hesap çağırmasını sağlayın. Kağıt masa planına, karışan rezervasyon defterine ve masalar arasında boşa koşturulan dakikalara son.",
    },
    intro:
      "Yoğun bir serviste en çok kaybedilen şey zamandır: hangi masa yeni boşaldı, hangisi hesap bekliyor, akşam 20:00 rezervasyonu hangi masaya yazılmıştı? HummyTummy Masa & Sipariş modülü, salonunuzun gerçek yerleşimini birebir dijitale taşıyarak bu soruların hepsini tek bakışta yanıtlar. Masaları sürükle-bırak ile yerleştirdiğiniz kat planında her masanın durumunu -boş, dolu, rezerve- canlı renklerle görür; kalabalık gruplar için masaları birleştirir, kalkan grupları yeniden ayırırsınız. Misafirleriniz QR menü üzerinden tek dokunuşla garson çağırabilir veya hesap isteyebilir; gelen rezervasyonları ise hem yönetim panelinden hem de herkese açık rezervasyon sayfanız üzerinden tek bir yerde toplarsınız. Kısacası salonun nabzını gerçek zamanlı tutan, personelinizi masalar arasında boşuna koşturmaktan kurtaran bütünleşik bir masa yönetim merkezi.",
    blocks: [
      {
        title: "Salonunuzu birebir dijitale taşıyan kat planı editörü",
        body: "Restoranınızın gerçek yerleşimini ekranda yeniden kurun. Masaları sürükle-bırak yöntemiyle istediğiniz noktaya konumlandırır, salonun düzenini ister kuşbakışı 2B ister gerçekçi 3B görünümde çalışırsınız. Her masanın rengi durumunu anlatır: boş, dolu ve rezerve masalar tek bakışta ayrışır, böylece personeliniz 'yeni gelen grubu nereye oturtalım' derdine düşmeden doğru masaya yönlenir. Şubeniz büyüdükçe ya da salon düzenini değiştirdikçe planı dilediğiniz kadar yeniden şekillendirebilirsiniz. Kat planı canlı çalışır; bir masanın durumu değiştiği anda ekran kendiliğinden güncellenir, siz de salonu bizzat dolaşmadan anlık doluluğunuzu görürsünüz.",
        bullets: [
          "Sürükle-bırak ile masa yerleştirme ve salon düzenini birebir kurma",
          "Kuşbakışı 2B ve gerçekçi 3B görünüm arasında seçim",
          "Boş / dolu / rezerve masaları renklerle ayıran canlı durum takibi",
          "Değişen düzene göre planı istediğiniz zaman yeniden şekillendirme",
        ],
      },
      {
        title: "Kalabalık gruplar için masa birleştirme ve bölme",
        body: "Servis akışı hiçbir zaman sabit değildir; sekiz kişilik bir grup gelir, iki masa yan yana birleşir, sonra bir kısmı kalkıp masalar yeniden ayrılır. HummyTummy'de birkaç dokunuşla masaları birleştirerek büyük gruplara tek bir düzen kurar, ihtiyaç bittiğinde birleştirdiğiniz masaları tekrar ayırırsınız. Bu esneklik sayesinde kapasitenizi anlık talebe göre yönetir, kat planınızı sabit bir şemaya hapsetmeden gerçek servise uydurursunuz. Masalar arasındaki her değişiklik plana anında yansıdığı için personeliniz hangi masanın hangi grupla birleştiğini şaşırmaz.",
        bullets: [
          "Büyük gruplar için birkaç dokunuşla masa birleştirme",
          "İhtiyaç bittiğinde birleştirilen masaları yeniden ayırma",
          "Kapasiteyi anlık talebe göre esnetebilme",
          "Her değişikliğin kat planına anında yansıması",
        ],
      },
      {
        title: "Rezervasyonları tek ekranda toplayan yönetim akışı",
        body: "Rezervasyon defterinin karıştığı, iki grubun yanlışlıkla aynı masaya yazıldığı günler geride kalsın. Herkese açık rezervasyon sayfanız sayesinde misafirleriniz kendi başlarına rezervasyon talebi oluşturabilir; siz de gelen tüm rezervasyonları tek bir yönetim ekranından görür, isim ya da tarihle arama yaparak istediğiniz kayda saniyeler içinde ulaşırsınız. Rezerve masalar kat planında ayrı bir durumla işaretlendiği için, dolu bir salonda akşam için tutulan masayı personeliniz yanlışlıkla başka misafire açmaz. Rezervasyon ile masa yerleşimi aynı sistemde konuştuğundan, salonunuzu doluluğa göre önceden planlamak çok daha kolaylaşır.",
        bullets: [
          "Misafirlerin kendi talebini girebildiği herkese açık rezervasyon sayfası",
          "Tüm rezervasyonları tek ekrandan görüntüleme, isim/tarih ile hızlı arama",
          "Rezerve masaların kat planında ayrı durumla işaretlenmesi",
          "Çift rezervasyon ve masa çakışmasını önleyen bütünleşik görünüm",
        ],
      },
    ],
    how: {
      heading: "Masa & Sipariş yönetimi nasıl çalışır?",
      steps: [
        {
          title: "Salonunuzu kat planı editöründe kurun",
          body: "Masalarınızı sürükle-bırak ile yerleştirip restoranınızın gerçek düzenini oluşturun. Salonu 2B veya 3B görünümde düzenler, gerektiğinde masaları birleştirip ayırarak kapasitenizi esnetirsiniz.",
        },
        {
          title: "Masa durumlarını canlı takip edin",
          body: "Servis başladığında kat planı canlı çalışır: boş, dolu ve rezerve masaları renkleriyle tek bakışta görür, salonu bizzat dolaşmadan doluluğunuzu tek ekrandan yönetirsiniz.",
        },
        {
          title: "Rezervasyonları toplayın ve planlayın",
          body: "Herkese açık rezervasyon sayfanızdan gelen talepleri tek yönetim ekranında görün, isim veya tarihle arayıp hızlıca bulun ve rezerve masaları kat planında işaretleyerek çakışmayı baştan önleyin.",
        },
        {
          title: "Misafir taleplerini anında karşılayın",
          body: "Misafirler QR menüden garson veya hesap çağırdığında talep, masa numarasıyla birlikte personelinize düşer; ekibiniz salonu tarayarak vakit kaybetmeden doğru masaya doğru zamanda yönelir.",
        },
      ],
    },
    advantages: [
      "Salonun gerçek yerleşimini birebir yansıtan sürükle-bırak kat planı",
      "Boş, dolu ve rezerve masaları renklerle gösteren canlı durum takibi",
      "Kuşbakışı 2B ve gerçekçi 3B görünüm arasında seçim",
      "Büyük gruplar için masa birleştirme, ihtiyaç bitince yeniden ayırma",
      "Herkese açık rezervasyon sayfası ve tek ekrandan aranabilir rezervasyon yönetimi",
      "QR menüden garson ve hesap çağrısıyla azalan bekleme süreleri",
    ],
    faq: [
      {
        q: "Kat planında masaları kendi salonuma göre düzenleyebilir miyim?",
        a: "Evet. Masaları sürükle-bırak ile istediğiniz yere yerleştirerek restoranınızın gerçek düzenini birebir kurabilirsiniz. Salonu 2B veya 3B görünümde düzenler, düzeniniz değiştikçe planı yeniden şekillendirirsiniz.",
      },
      {
        q: "İki masayı birleştirip sonra tekrar ayırabilir miyim?",
        a: "Evet. Kalabalık bir grup geldiğinde masaları birleştirebilir, grup kalktığında ya da düzen değiştiğinde birleştirdiğiniz masaları yeniden ayırabilirsiniz. Böylece kapasitenizi anlık ihtiyaca göre esnetirsiniz.",
      },
      {
        q: "Rezervasyonları müşteriler mi oluşturuyor, yoksa ben mi giriyorum?",
        a: "İkisi de mümkün. Misafirleriniz herkese açık rezervasyon sayfanızdan kendi taleplerini oluşturabilir; siz de tüm rezervasyonları tek yönetim ekranından görüp isim veya tarihle arayarak yönetebilirsiniz.",
      },
      {
        q: "Misafirler masadan garson veya hesap çağırabiliyor mu?",
        a: "Evet. QR menü üzerinden tek dokunuşla garson çağırabilir ya da hesap isteyebilirler. Talep, masa numarasıyla birlikte personelinize anında iletilir.",
      },
      {
        q: "Masa durumları gerçek zamanlı olarak mı güncelleniyor?",
        a: "Evet. Kat planı canlı çalışır; bir masanın durumu değiştiğinde ekran kendiliğinden güncellenir ve boş, dolu, rezerve masaları renkleriyle tek bakışta ayırt edersiniz.",
      },
    ],
    ctaTitle: "Salonunuzu dijitale taşıyın, her masayı tek ekrandan yönetin",
  },
  rezervasyon: {
    hero: {
      eyebrow: "Rezervasyon Yönetimi",
      title: "Boş masa da kalmasın, kapıdan geri dönen misafir de",
      subtitle:
        "Telefonla gelen talebi de, müşterinin internetten kendi bıraktığı talebi de tek ekranda toplayın. Uygunluğu HummyTummy hesaplasın, ayırdığınız masayı kat planında görün, rezervasyonun her durum değişimi misafire kendiliğinden bildirilsin. Rezervasyon defteri, çakışan masalar ve unutulan aramalar geride kalsın.",
    },
    intro:
      "Akşamın en yoğun saatinde telefon çalıyor, elinizde kalem yok, defterdeki isimler birbirine karışıyor; birazdan gelecek 6 kişilik grubun hangi masaya oturacağını kimse tam bilmiyor. Rezervasyonu kâğıda ya da aklınıza yazdığınız her yerde bu kargaşa kaçınılmaz. HummyTummy rezervasyon modülü bu işi baştan sona dijitalleştirir: personelinizin içeriden aldığı her talep ve müşterinizin internetten kendi bıraktığı her talep aynı takvimde birleşir. Sistem o saatte gerçekten boş masa var mı diye uygunluğu kendisi hesaplar, seçtiğiniz masayı kat planında canlı olarak yerleştirir. Siz de sabah ilk iş günün doluluğunu bir bakışta görür, hangi masanın kaçta boşalacağını, hangi grubun kaç kişiyle geleceğini şaşırmadan planlarsınız.",
    blocks: [
      {
        title: "İçeriden alın, dışarıdan da gelsin — tek takvim",
        body: "Rezervasyonun tek bir kanalı yoktur. Telefonla arayan sadık müşteriyi personeliniz birkaç saniyede sisteme işler; internetten gelmek isteyen misafir ise işletmenizin public rezervasyon ekranından tarih, saat ve kişi sayısını girip talebini kendisi bırakır. İki kanal da aynı yerde toplandığı için 'çift kayıt' ya da 'birinin defterde, ötekinin telefonda kalması' derdi ortadan kalkar. Gelen public talepleri personeliniz görüp onaylar; onay vermeden hiçbir talep masaya kesinleşmez, yani kontrol her zaman sizde kalır.",
        bullets: [
          "Personel (dahili) rezervasyon: telefon ve kapıdan gelen talepleri saniyeler içinde kaydedin",
          "Müşteri (public) rezervasyon: misafir tarih, saat ve kişi sayısını kendi girsin, siz onaylayın",
          "İki kanal tek takvimde birleşir; defter ve not kâğıdı devri biter",
          "Kişi sayısı, iletişim bilgisi ve özel notlar her kayıtta yanınızda",
        ],
      },
      {
        title: "Uygunluğu sistem hesaplasın, masayı kat planında görün",
        body: "Rezervasyonun en riskli anı 'acaba o saatte yerimiz var mı?' sorusudur. HummyTummy istenen tarih ve saat için uygunluğu kendisi hesaplar; o dilimde kapasiteniz doluysa üst üste kayıt açıp iki grubu aynı masaya oturtma hatasına düşmezsiniz. Dahası rezervasyon kat planınıza bağlıdır: hangi masayı ayırdığınızı salonun gerçek yerleşimi üzerinde görür, o akşam masaların nasıl dolacağını gözünüzde canlandırırsınız. Böylece 8 kişilik grubu 4'lük masaya yazma ya da pencere kenarını iki kez söz verme kazaları yaşanmaz.",
        bullets: [
          "İstenen saat için uygunluk otomatik hesaplanır; çakışan kayıt engellenir",
          "Rezervasyon kat planıyla entegre — hangi masa, nerede, net görünür",
          "Salonun o akşamki doluluğunu tek ekranda planlayın",
          "Kapasitenizi aşan taleplerde erkenden alternatif saat önerebilirsiniz",
        ],
      },
      {
        title: "Gelmeyen misafir masayı kilitlemesin: no-show ve sorgulama ekranı",
        body: "Rezervasyon alıp misafirin gelmemesi (no-show) her işletmenin sessiz zararıdır: masa boş bekler, o akşam belki başka misafiri geri çevirmişsinizdir. Modül, rezervasyon saati geçtikten sonra tanımlı bekleme süresi dolduğunda kaydı gelmedi (no-show) olarak işaretler ve masayı otomatik serbest bırakır; böylece boş bekleyen masa, kimse fark etmeden akşamı tüketmez. Misafir tarafında ise bir sorgulama (lookup) ekranı vardır: müşteri kendi rezervasyonunu bilgileriyle aratıp durumunu görebilir, sizi tekrar aramak zorunda kalmaz. Personeliniz de günün listesine bakıp kimin geleceğini, kimin hâlâ onay beklediğini tek bakışta izler.",
        bullets: [
          "Rezervasyon saati geçtikten sonra bekleme süresi dolunca masa otomatik serbest kalır",
          "Müşteri sorgulama ekranından kendi rezervasyonunu aratıp durumunu görür",
          "Günün rezervasyon listesi personel için tek ekranda, saat sırasına dizili",
          "Bekleyen ve onaylı talepler ayrışır; hiçbiri gözden kaçmaz",
        ],
      },
    ],
    how: {
      heading: "Rezervasyon nasıl çalışır?",
      steps: [
        {
          title: "Talep gelir",
          body: "Telefonla arayan misafiri personeliniz birkaç alanla kaydeder; internetten gelen misafir ise işletmenizin public ekranından tarih, saat ve kişi sayısını girip talebini kendisi bırakır. Her iki yol da aynı takvime düşer.",
        },
        {
          title: "Uygunluk hesaplanır",
          body: "Sistem o tarih ve saat için kapasitenizi kontrol eder. Uygunsa kaydı açarsınız; doluysa çakışmayı önceden görür, alternatif saat ya da masayla ilerlersiniz. Seçtiğiniz masa kat planı üzerinde belli olur.",
        },
        {
          title: "Onay ve yerleşim",
          body: "Public talebi personeliniz gözden geçirip onaylar ve masayı kat planında ayırır. Rezervasyon artık salonunuzun o akşamki planının bir parçasıdır ve günün listesinde görünür.",
        },
        {
          title: "Hatırlatma ve gün",
          body: "Rezervasyon onaylandığında ya da iptal edildiğinde misafire e-posta gider. Misafir sorgulama ekranından durumunu görebilir; personeliniz de listeden kimin geleceğini izleyerek masayı zamanında hazırlar.",
        },
      ],
    },
    advantages: [
      "Dahili ve public rezervasyon tek takvimde: telefon, kapı ve internet aynı yerde",
      "Uygunluk otomatik hesaplanır; aynı masaya iki grup yazma hatası engellenir",
      "Kat planıyla entegre — hangi masayı ayırdığınızı gerçek yerleşimde görürsünüz",
      "Durum değişimlerinde misafire e-posta gider: oluşturuldu, onaylandı, reddedildi, iptal edildi",
      "Müşteri kendi rezervasyonunu sorgulama ekranından aratır, sizi meşgul etmez",
      "Günün doluluğu ve bekleyen talepler personel için tek bakışta net",
    ],
    faq: [
      {
        q: "Müşteriler internetten kendileri rezervasyon yapabiliyor mu?",
        a: "Evet. İşletmenizin public rezervasyon ekranından misafir tarih, saat ve kişi sayısını girip talebini bırakır. Bu talep personelinizin takvimine düşer; siz gözden geçirip onaylarsınız. Kontrol her zaman sizde kalır, hiçbir talep siz onaylamadan masaya kesinleşmez.",
      },
      {
        q: "Aynı saate iki rezervasyonu yanlışlıkla üst üste alır mıyım?",
        a: "Sistem istenen tarih ve saat için uygunluğu kendisi hesaplar. Kapasiteniz o dilimde doluysa çakışmayı önceden görür ve üst üste kayıt açmanızı engeller; böylece iki grubu aynı masaya oturtma kazası yaşanmaz. Doluysa alternatif bir saatle ilerleyebilirsiniz.",
      },
      {
        q: "Rezervasyon masalarımla, kat planımla bağlı mı?",
        a: "Evet, rezervasyon kat planınıza entegredir. Hangi masayı ayırdığınızı salonun gerçek yerleşimi üzerinde görür, o akşam masaların nasıl dolacağını planlarsınız. Grup büyüklüğüne uygun masayı doğru seçmek çok daha kolaylaşır.",
      },
      {
        q: "Gelmeyen misafirler (no-show) için ne yapıyor?",
        a: "Modül, rezervasyon saati geçtikten sonra tanımlı bekleme süresi dolduğunda kaydı gelmedi (no-show) olarak işaretler ve masayı otomatik serbest bırakır; böylece boş bekleyen masa, kimse fark etmeden akşamı tüketmez. Ayrıca günün listesinden kimin onaylı, kimin beklemede olduğunu görüp masayı boşuna bekletmezsiniz.",
      },
      {
        q: "Rezervasyon ücretsiz çekirdeğe dahil mi?",
        a: "Hayır; bu ekran Rezervasyon Sistemi modülüne dahildir (yıllık, lisans ön koşuluyla). Modülü açtığınız anda hem personel hem müşteri tarafı, uygunluk hesaplama ve sorgulama ekranı tümüyle kullanılabilir olur. Masa ve kat planının kendisi ücretsiz çekirdeğe dahildir; modülü eklemeden de masalarınızı yönetmeye devam edersiniz.",
      },
    ],
    ctaTitle:
      "Boş masayı da, kaçan misafiri de bitirin — rezervasyonu HummyTummy'ye taşıyın",
  },
  "garson-cagri": {
    hero: {
      eyebrow: "Garson Çağrı & Self-Pay",
      title:
        "Misafir elini kaldırmadan garsonu çağırsın, hesabını kendi telefonundan kapatsın",
      subtitle:
        "QR menüye gömülü yazılımsal garson çağrısı ve hesap isteme, talebi o masaya bakan personele anlık bildirim olarak düşürür. İsteğe bağlı self-pay ile masadaki misafir adisyonunu kalem kalem seçip online öder, para doğrudan restoranın kendi PayTR/iyzico hesabına geçer; bekleme kısalır, masa devir hızı artar, hiçbir tutar tampere edilemez.",
    },
    intro:
      "Yoğun serviste en çok kaybedilen şey zamandır: misafir garsonla göz teması kurmak için beklerken, garson da hesabı getirip POS'a dönmek için masa turu atar. HummyTummy Garson Çağrı & Self-Pay bu iki sürtünme noktasını QR menünün içine gömer. Masasındaki karekodu okutan misafir tek dokunuşla garson çağırır ya da hesabını ister; talep, o masayı gören personele anında bildirim olarak iletilir. Dilerseniz self-pay'i açar, misafirin adisyonunu kendi telefonundan — tüm hesap ya da yalnızca kendi seçtiği kalemler — online kapatmasına izin verirsiniz; ödeme sizin bağladığınız PayTR veya iyzico hesabına geçer. Fiyatı her zaman sunucu belirler; misafirin ekranında oynanmaya çalışılan hiçbir tutar tahsilata yansımaz.",
    blocks: [
      {
        title: "Tek dokunuşla garson çağrısı ve hesap isteme",
        body: "Misafir masasındaki QR menüyü açtığında garson çağırmak ve hesap istemek için el kaldırmasına, göz teması kurmayı beklemesine gerek kalmaz. Tek dokunuşla gönderdiği talep, hangi masadan geldiğiyle etiketlenip o masaya bakan personelin ekranına anlık bildirim olarak düşer. Ekip artık salonu tarayarak kimin ne istediğini tahmin etmek yerine doğrudan gerçek talebe yönelir.",
        bullets: [
          "QR menüdeki 'Garson çağır' ve 'Hesap iste' butonları, talebi doğrudan o masaya bakan personelin ekranına anlık bildirim olarak iletir.",
          "Her çağrı geldiği masayla etiketlenir; personel kimin neyi istediğini tahmin etmek zorunda kalmaz.",
          "Misafir el kaldırıp beklemez; garson da boş masa taramak yerine yalnızca gerçek talebe koşar.",
          "Çağrı ve hesap isteme, ekstra bir cihaz ya da masa zili gerektirmeden tümüyle mevcut QR menü üzerinden çalışır.",
        ],
      },
      {
        title: "Masadan kalem kalem veya bölüşerek self-pay ödeme",
        body: "Self-pay açık olduğunda misafir kendi QR oturumundan adisyonunu görür ve masadan kalkmadan öder. İster tüm hesabı kapatır, ister kalabalık bir masada yalnızca kendi seçtiği kalemleri işaretleyip payını öder. Ödeme restoranın kendi PayTR veya iyzico sanal POS hesabından online alınır ve onaylandığı anda ilgili kalemler adisyonda kapanır; 'kim ne yedi' pazarlığı ya da para üstü telaşı serviste yaşanmaz.",
        bullets: [
          "Misafir kendi QR oturumundan adisyonu görür; tüm hesabı ödeyebilir ya da yalnızca seçtiği kalemleri işaretleyip payını kapatabilir.",
          "Kalabalık masalarda herkes kendi payını ayrı ayrı öder; bölüşme hesabı serviste değil, telefonda çözülür.",
          "Ödeme restoranın kendi PayTR veya iyzico sanal POS hesabından online alınır; tahsilat onaylandığı anda ilgili kalemler adisyonda kapanır.",
          "Self-pay isteğe bağlıdır: kendi PayTR veya iyzico hesabınızı bağlayıp POS ayarlarından masadan ödemeyi açtığınızda devreye girer.",
        ],
      },
      {
        title: "Fiyat kontrolü sizde, adisyon her zaman tutarlı",
        body: "Self-pay'de misafire ödeme yetkisi verirsiniz ama fiyatlama yetkisini asla bırakmazsınız. Ödenecek tutarın kaynağı her zaman sunucudur; misafirin telefonunda görünen ya da değiştirilmeye çalışılan hiçbir değer tahsilata yansımaz. Misafir ödemesi ve personel tahsilatı aynı adisyonda birleşir, kalan bakiye her an net görünür ve kapanışta masa üstü sürpriz oluşmaz.",
        bullets: [
          "Ödenecek tutarın kaynağı her zaman sunucudur; misafirin ekranında oynanan hiçbir fiyat tahsilata yansımaz.",
          "Self-pay ödemeleri normal POS tahsilatıyla aynı adisyona işlenir; hesap ikiye bölünse bile tek tutarlı toplamda buluşur.",
          "Hangi şubelerin self-pay'e açık olduğunu siz belirlersiniz; özellik şube bazında açılıp kapatılabilir.",
          "Kısmi ödemelerde kalan bakiye adisyonda net görünür, böylece kapanış anında sürpriz yaşanmaz.",
        ],
      },
    ],
    how: {
      heading: "Nasıl çalışır?",
      steps: [
        {
          title: "QR menüyü masaya taşıyın",
          body: "Her masaya kendi karekodunu yerleştirin. Misafir kendi telefonuyla menüyü açtığında garson çağırma, hesap isteme ve (açıksa) self-pay aynı ekrandan erişilebilir olur; ek donanım gerekmez.",
        },
        {
          title: "Misafir çağırsın ya da hesabını istesin",
          body: "Tek dokunuşla 'Garson çağır' veya 'Hesap iste'. Talep, masanın numarasıyla birlikte personele anlık bildirim olarak düşer ve ekip doğrudan o masaya yönelir.",
        },
        {
          title: "Self-pay ile masadan ödeme",
          body: "Self-pay açıksa misafir adisyonu görür, tüm hesabı ya da seçtiği kalemleri işaretler ve online öder; para doğrudan restoranın hesabına geçer. Onaylanan ödeme aynı anda adisyonda kapanır.",
        },
        {
          title: "Adisyon tek yerde toplansın",
          body: "İster personel POS'tan tahsil etsin, ister misafir kendi ödesin; tüm ödemeler aynı adisyonda birleşir, kalan bakiye ve kapanış her an nettir.",
        },
      ],
    },
    advantages: [
      "Misafir bekleme süresi kısalır: çağrı ve hesap talebi el kaldırmadan, anında personele ulaşır.",
      "Masa devir hızı artar: hesap isteme ve ödeme, garsonun masaya iki kez gidip gelmesini beklemeden tamamlanır.",
      "Personel yükü azalır: ekip salonu taramak yerine yalnızca gerçek taleplere yönelir.",
      "Bölüşmeli ödeme dertsiz olur: kalabalık masada herkes kendi payını kendi telefonundan kapatır.",
      "Tahsilat güvenli ve tutarlı: fiyatı hep sunucu belirler, self-pay ödemesi restoranın kendi PayTR/iyzico hesabından alınıp aynı adisyona işlenir.",
      "Kontrol sizde: self-pay şube bazında opt-in; istediğiniz yerde açar, istemediğiniz yerde kapalı tutarsınız.",
    ],
    faq: [
      {
        q: "Garson çağrısı için masaya ayrı bir zil ya da cihaz almam gerekiyor mu?",
        a: "Hayır. Garson çağrısı ve hesap isteme tümüyle mevcut QR menü üzerinden çalışır; misafir kendi telefonuyla karekodu okuttuğunda butonlar zaten oradadır. Ek donanım, masa zili veya çağrı cihazı gerekmez.",
      },
      {
        q: "Self-pay her şubede otomatik açık mı?",
        a: "Hayır, self-pay isteğe bağlıdır. Kendi PayTR veya iyzico hesabınızı panele bağlayıp POS ayarlarından masadan ödemeyi açtığınızda devreye girer. Açmadığınız sürece misafir yalnızca garson çağırır ve hesap ister; ödemeyi personel alır.",
      },
      {
        q: "Misafir telefonundaki fiyatı değiştirip daha az ödeyebilir mi?",
        a: "Hayır. Ödenecek tutar her zaman sunucu tarafından belirlenir. Misafirin ekranında görünen ya da değiştirilmeye çalışılan hiçbir değer tahsilata yansımaz; ödeme sağlayıcınıza giden tutar adisyonun gerçek toplamıdır.",
      },
      {
        q: "Kalabalık bir masada herkes kendi payını ayrı ödeyebilir mi?",
        a: "Evet. Self-pay açıkken misafir tüm hesabı ödeyebileceği gibi yalnızca kendi seçtiği kalemleri de işaretleyip payını kapatabilir. Her kısmi ödeme sonrası kalan bakiye adisyonda net görünür.",
      },
      {
        q: "Self-pay hangi ödeme yöntemlerini destekliyor?",
        a: "Self-pay online ödemeleri restoranın kendi PayTR veya iyzico sanal POS hesabından kartla alınır. Yemek kartı (ör. Multinet/Sodexo) ile online tahsilat ya da masadaki kart okuyucu terminalinden çekim self-pay kapsamında değildir; bu tür tahsilatları personel alır.",
      },
    ],
    ctaTitle:
      "Misafirlerinizi bekletmeyi bırakın: garson çağrısını ve masadan ödemeyi bugün açın",
  },
  "mutfak-ekrani-kds": {
    hero: {
      eyebrow: "Mutfak Ekranı (KDS)",
      title: "Mutfakta sipariş kaosuna son",
      subtitle:
        "Adisyon kağıdı, bağıra çağıra sipariş okuma ve unutulan masalar geride kaldı. Salondan, QR menüden veya POS'tan girilen her sipariş, verildiği anda mutfak ekranınıza canlı düşer; ekibiniz neyi, hangi masaya, ne zaman hazırlayacağını tek bakışta görür.",
    },
    intro:
      'HummyTummy Mutfak Ekranı (KDS), sipariş alınan her noktayı mutfağınıza gerçek zamanlı olarak bağlar. Garson POS\'ta siparişi onayladığı ya da müşteri masadaki QR menüden gönderdiği saniyede ürünler kalem kalem mutfak ekranında belirir; kimse kağıt fişin mutfağa ulaşmasını beklemez, hiçbir kalem gözden kaçmaz. Her sipariş için hazırlanıyor ve hazır durumu, ait olduğu masa ve o ana kadar geçen bekleme süresi ekranda net görünür; yeni bir sipariş düştüğünde sesli ve görsel uyarı ekibi anında haberdar eder. Yoğun serviste mutfağın nabzını tek ekrandan tutar, tabakların doğru sırayla çıkmasını sağlar ve müşteriye \\"siparişim ne oldu?\\" dedirtmezsiniz.',
    blocks: [
      {
        title: "Siparişler mutfağa anında, canlı düşer",
        body: "KDS'in kalbi, sipariş alınan noktayla mutfak arasındaki gerçek zamanlı bağlantıdır. Salondaki garson POS'ta siparişi onayladığında ya da müşteri masadaki QR menüden gönderdiğinde, ürünler Socket.IO altyapısı üzerinden mutfak ekranına aynı anda yansır. Fişin yazıcıdan çıkmasını, birinin mutfağa götürmesini veya sözlü iletilmesini beklemek yok; bilgi bir kez giriliyor ve doğrudan hazırlayacak kişinin önüne geliyor. Böylece yanlış okunan siparişler, atlanan kalemler ve mutfağa geç ulaşan fişlerin yol açtığı gecikmeler kökten azalır.",
        bullets: [
          "Sipariş verildiği anda ekranda: yazıcı fişi beklemeye ya da sözlü iletime gerek kalmaz",
          "POS, salon ve QR menüden gelen tüm siparişler tek mutfak ekranında toplanır",
          "Her kartta masa/sipariş bilgisi, ürünler ve adetler kalem kalem listelenir",
          "Bağlantı canlı tutulur; yeni sipariş kendiliğinden belirir, ekranı yenilemeye gerek yok",
        ],
      },
      {
        title: "Hazırlanıyor / hazır takibi, süre ve uyarılarla",
        body: 'Mutfak ekranı siparişi yalnızca göstermez, akışı yönetmenizi sağlar. Ekip her siparişi "hazırlanıyor" durumuna alır, tamamlandığında "hazır" olarak işaretler; böylece hangi siparişin sırada beklediği, hangisinin pişmekte olduğu ve hangisinin servise hazır olduğu tek bakışta bellidir. Her kartta o siparişin girişinden bu yana geçen süre göründüğü için uzayan siparişleri erken fark eder, bekleyen masaları gözden kaçırmazsınız. Yeni bir sipariş düştüğünde sesli ve görsel uyarı devreye girer; mutfak gürültülü ve ekrana sürekli bakılamayacak kadar yoğun olsa bile hiçbir sipariş fark edilmeden kalmaz.',
        bullets: [
          "Hazırlanıyor ve hazır durumlarıyla her siparişin akışın neresinde olduğu net",
          "Kart üzerindeki bekleme süresi görünür; uzayan siparişleri erkenden yakalarsınız",
          "Yeni sipariş için sesli + görsel uyarı: yoğun mutfakta bile gözden kaçmaz",
          "Hazır işaretlenen sipariş gerçek zamanlı olarak sisteme yansır, servis hızlanır",
        ],
      },
      {
        title: "Donanım ekranlarına yansır, her şube kendi mutfağını görür",
        body: "HummyTummy'nin cihaz ağı (device-mesh) sayesinde mutfak ekranı tek bir tarayıcı sekmesiyle sınırlı kalmaz; siparişler mutfağa kurduğunuz eşleşmiş donanım ekranlarına da yansır. Böylece hazırlık istasyonunun tam karşısına asacağınız büyük bir ekranda ekibiniz, elleri işteyken bile siparişleri rahatça takip eder. Çok şubeli işletmelerde her şube kendi mutfak ekranını görür: bir şubenin siparişleri diğerinin ekranına düşmez, her mutfak yalnızca kendi işini takip eder. Bu sürümde şube başına tek ve birleşik bir mutfak akışı çalışır; ızgara, bar, tatlı gibi ayrı istasyon ekranlarına bölme bulunmaz.",
        bullets: [
          "Cihaz ağıyla siparişler mutfaktaki donanım ekranına da yansıtılır",
          "Çok şubeli kurulumda her şube yalnızca kendi mutfak siparişlerini görür",
          "Şube başına tek, birleşik mutfak akışı: tüm siparişler tek yerde toplanır",
          "Ekranı mutfağın istediğiniz noktasına konumlandırıp elleri serbest bırakırsınız",
        ],
      },
    ],
    how: {
      heading: "Mutfak Ekranı nasıl çalışır?",
      steps: [
        {
          title: "Sipariş girilir",
          body: "Garson POS'tan siparişi onaylar ya da müşteri masadaki QR menüden gönderir. Sipariş tek bir kaynağa kaydedilir; ayrıca fiş yazdırmaya veya mutfağa elden iletmeye gerek kalmaz.",
        },
        {
          title: "Mutfak ekranına canlı düşer",
          body: "Kaydedilen sipariş anında mutfak ekranında ve eşleşmiş donanım ekranlarında belirir. Sesli ve görsel uyarı ekibi haberdar eder; kartta masa, ürünler ve adetler görünür.",
        },
        {
          title: "Ekip hazırlığı yönetir",
          body: 'Aşçı siparişi "hazırlanıyor" durumuna alır. Kart üzerinde geçen süre işlemeye başlar; aynı anda gelen birden çok sipariş, geliş sırası ve bekleme süresiyle takip edilir.',
        },
        {
          title: "Hazır işaretlenir, servise geçer",
          body: 'Sipariş tamamlandığında "hazır" olarak işaretlenir. Hazır durumu gerçek zamanlı olarak sisteme yansır ve servis ekibi masayı toplayarak döngüyü kapatır.',
        },
      ],
    },
    advantages: [
      "Kağıt adisyon ve sözlü sipariş iletiminin yarattığı hata ve gecikmeyi ortadan kaldırır",
      "Siparişler verildiği anda mutfakta belirir; servis süresi kısalır, masalar daha hızlı döner",
      "Sesli ve görsel uyarıyla yoğun serviste hiçbir sipariş gözden kaçmaz",
      "Hazırlanıyor/hazır durumu ve bekleme süresiyle mutfağın nabzını tek ekrandan tutarsınız",
      "Donanım ekranıyla eller serbest; ekranı mutfağın uygun noktasına konumlandırıp sürekli görünürlük sağlarsınız",
      "7/24 bulut ve kolay kurulum; çok şubeli işletmede her şube kendi mutfak akışını ayrı görür",
    ],
    faq: [
      {
        q: "Sipariş mutfağa ne kadar sürede düşer?",
        a: "Sipariş POS'tan onaylandığı ya da QR menüden gönderildiği anda, gerçek zamanlı bağlantı üzerinden mutfak ekranında belirir. Fiş yazdırma veya sözlü iletim beklemeye gerek kalmaz.",
      },
      {
        q: "Izgara, bar ve tatlı için ayrı ayrı ekran kurabilir miyim?",
        a: "Bu sürümde her şube için tek ve birleşik bir mutfak ekranı çalışır; tüm siparişler orada toplanır. İstasyon bazlı (ızgara/bar/tatlı ayrı ekran) yönlendirme bulunmaz, siparişleri tek akışta durum ve süreyle yönetirsiniz.",
      },
      {
        q: "Yeni sipariş geldiğini ekibim nasıl fark eder?",
        a: "Her yeni sipariş düştüğünde sesli ve görsel bir uyarı devreye girer. Mutfak gürültülü olsa ya da ekrana sürekli bakılamasa bile ekip anında haberdar olur.",
      },
      {
        q: "Mutfağa büyük bir dokunmatik ekran kurabilir miyim?",
        a: "Evet. Cihaz ağı (device-mesh) sayesinde siparişler eşleşmiş donanım ekranlarına da yansır; mutfağa astığınız büyük bir ekranda ekibiniz elleri serbest şekilde siparişleri takip eder.",
      },
      {
        q: "Birden fazla şubem var, siparişler birbirine karışır mı?",
        a: "Hayır. Her şube yalnızca kendi mutfak siparişlerini görür; bir şubenin siparişleri diğerinin ekranına düşmez. Her mutfak yalnızca kendi işini takip eder.",
      },
    ],
    ctaTitle: "Mutfağınızı canlı sipariş akışıyla tanıştırın",
  },
  "stok-envanter": {
    hero: {
      eyebrow: "Stok & Envanter",
      title:
        "Depodaki her gramın hesabını tutun, mutfaktaki kâr sızıntısını durdurun",
      subtitle:
        "Reçeteyi bir kez tanımlayın; satış gerçekleştikçe malzemeler gramajına kadar, mükerrer düşmeden stoktan insin. Tedarikçiden mal kabulüne, dönem sayımından fire kaydına kadar tüm envanteriniz tek panoda; tahminle değil, izi tutulan gerçek stok hareketleriyle.",
    },
    intro:
      'Restoran ve kafelerde kârın önemli bir kısmı fark edilmeden mutfakta erir: kayan porsiyonlar, deftere geçmeyen fireler, sürekli ertelenen sayımlar, kafada tutulan maliyetler. HummyTummy Stok & Envanter modülü satışı stoğa bağlayarak tam da bu boşluğu kapatır. Her menü ürünü için reçete tanımlarsınız; POS\'ta o ürün satıldığı an, içindeki malzemeler tanımladığınız gramaj kadar stoktan otomatik iner. Tedarikçi kartları, satınalma siparişleri, mal kabulü, dönemsel sayım ve fire kayıtları aynı sistemde birleşir; her biri malzeme hareketi olarak iz bırakır. Böylece \\"elimde ne var, bu tabak bana kaça mal oluyor, kaçak nerede\\" sorularının cevabını hafızanıza ya da tahmine değil, geriye dönük denetlenebilen gerçek stok hareketlerine dayanarak verirsiniz.',
    blocks: [
      {
        title: "Reçeteye bağlı otomatik stok düşümü",
        body: "Modülün kalbi reçetedir. Her menü ürünü için hangi malzemeden ne kadar kullanıldığını bir kez tanımlarsınız; POS'ta o ürün satıldığı anda malzemeler, belirlediğiniz gramaj kadar stoktan kendiliğinden düşer, elle giriş gerekmez. Düşüm idempotent çalışır: aynı adisyon yeniden işlense bile stok yalnızca bir kez azalır, hayalet düşüm oluşmaz. Sipariş iptal veya iade edildiğinde düşen miktar otomatik geri yüklenir. Her işlem 'sipariş düşümü' ya da 'düşüm iptali' olarak malzeme hareketlerine yazılır ve dilediğinizde geriye dönük denetlenebilir.",
        bullets: [
          "Her ürüne malzeme + gramaj reçetesi; satışta stok elle giriş olmadan iner",
          "Aynı adisyon iki kez işlense de stok bir kez azalır (mükerrer düşüm engelli)",
          "Sipariş iptal/iadesinde düşen stok otomatik geri yüklenir",
          "Her hareket sipariş düşümü / iptali olarak iz bırakır, denetlenebilir",
        ],
      },
      {
        title: "Tedarikçi, satınalma ve mal kabulü",
        body: "Stoğun yalnızca azalan tarafını değil, artan tarafını da aynı yerden yönetirsiniz. Tedarikçilerinizi kartlarıyla kaydeder, üzerlerine satınalma siparişi oluşturursunuz. Mal geldiğinde siparişi 'mal kabul' ile karşılarsınız; kabul edilen miktar stoğa otomatik eklenir ve alış fiyatı üzerinden malzeme maliyetiniz güncel kalır. Sipariş bir seferde tam gelmediyse kısmi kabul yapabilir, kalanı sonra karşılayabilirsiniz. Bir siparişi iptal etmeniz gerekirse eklenen stok da geri alınır; böylece kayıtlar her zaman fiili durumla örtüşür.",
        bullets: [
          "Tedarikçi kartları ve iletişim bilgileri tek yerde toplanır",
          "Satınalma siparişi oluşturun, geleni mal kabul ile stoğa alın",
          "Kısmi mal kabulü: eksik gelen siparişin kalanını sonra karşılayın",
          "Mal kabulünde stok otomatik artar, iptalde geri alınır; maliyet alış fiyatına göre güncellenir",
        ],
      },
      {
        title: "Sayım, fire ve kritik stok kontrolü",
        body: "Sistemdeki rakamla raftaki gerçeğin ayrışmaması için üç araç bir arada çalışır. Dönemsel sayımda fiili adedi girersiniz; sistemle aradaki fark otomatik hesaplanıp düzeltme hareketi olarak işlenir, kimin ne zaman saydığı kayıt altında kalır. Bozulan, son kullanma tarihi geçen, hasar gören, hazırlıkta zayi olan ya da fazla üretilen malzemeleri nedeniyle birlikte fire olarak kaydedersiniz; böylece görünmeyen kayıp rakama dönüşür. Belirlediğiniz kritik stok eşiğinin altına inen malzemeler için sistem otomatik uyarır. Hepsini stok panosunda anlık mevcut, hareket geçmişi ve maliyetle tek ekranda izlersiniz.",
        bullets: [
          "Dönemsel sayım: fiili adetle sistem farkı otomatik hesaplanıp düzeltme hareketine yazılır",
          "Fire nedenleri: son kullanma geçmiş, bozulma, hasar, hazırlık firesi, fazla üretim, müşteri iadesi",
          "Kritik eşik altına düşen malzeme için otomatik uyarı",
          "Stok panosunda anlık mevcut, hareketler ve maliyet tek ekranda",
        ],
      },
    ],
    how: {
      heading: "Nasıl çalışır?",
      steps: [
        {
          title: "Malzeme ve tedarikçileri tanımlayın",
          body: "Un, süt, et, sebze... her malzemeyi birimiyle (kilogram, litre, adet, porsiyon) ve kritik stok eşiğiyle sisteme girin, tedarikçilerinizi kartlarıyla kaydedin. Envanterinizin iskeleti bir kez kurulur.",
        },
        {
          title: "Ürün reçetelerini oluşturun",
          body: "Her menü ürününün içindeki malzemeleri gramajıyla eşleyin. Bir kez tanımlarsınız; satışta hangi malzemenin ne kadar düşeceğini bundan sonra sistem bilir.",
        },
        {
          title: "Satış ve alımları olağan akışta yönetin",
          body: "POS'ta satış oldukça reçeteler stoktan düşer; tedarikçiden mal geldikçe satınalma siparişini mal kabulüyle stoğa alırsınız. Günlük akışın dışında ekstra bir işlem gerekmez.",
        },
        {
          title: "Panodan izleyin, sayım ve fireyle kapatın",
          body: "Kritik stok uyarılarını takip edin, dönem sonunda sayımı yapın, fireyi nedeniyle kaydedin. Rakamlar her zaman raftaki gerçeği göstersin.",
        },
      ],
    },
    advantages: [
      "Tahmine değil, izi tutulan gerçek hareketlere dayalı stok",
      "Reçete bazlı otomatik düşümle porsiyon disiplini",
      "Mükerrer düşüm ve hayalet stok riski yok (idempotent)",
      "Fire ve sayım farkları kayıt altında, kaçak görünür hale gelir",
      "Alış fiyatına bağlı güncel malzeme maliyeti ve kâr kontrolü",
      "Çoklu şubede aynı standartla stok takibi",
    ],
    faq: [
      {
        q: "Stok, satış anında otomatik mi düşüyor?",
        a: "Evet. Bir menü ürünü satıldığında reçetesindeki malzemeler, tanımladığınız gramaj kadar stoktan otomatik düşer. Ayrıca elle stok girişi yapmanıza gerek kalmaz.",
      },
      {
        q: "Aynı sipariş iki kez işlenirse stok mükerrer düşer mi?",
        a: "Hayır. Düşüm idempotent çalışır; aynı adisyon tekrar işlense bile stok yalnızca bir kez azalır. Sipariş iptal veya iade edilirse düşen miktar otomatik geri yüklenir.",
      },
      {
        q: "Tedarikçiden gelen malı nasıl stoğa alırım?",
        a: "Tedarikçinize satınalma siparişi oluşturur, mal geldiğinde 'mal kabul' ile karşılarsınız. Kabul edilen miktar stoğa otomatik eklenir; sipariş tam gelmediyse kısmi kabul yapabilir, malzeme maliyeti alış fiyatına göre güncellenir.",
      },
      {
        q: "Fire ve sayım farklarını nasıl yönetiyorum?",
        a: "Bozulan, son kullanma tarihi geçen, hasar gören, hazırlıkta zayi olan ya da fazla üretilen malzemeleri nedeniyle birlikte fire olarak kaydedersiniz. Dönemsel sayımda ise fiili adet ile sistem arasındaki fark otomatik hesaplanıp düzeltme hareketine işlenir.",
      },
      {
        q: "Kritik stok uyarısı var mı?",
        a: "Evet. Her malzeme için kritik stok eşiği belirlersiniz; stok bu seviyenin altına düştüğünde sistem otomatik uyarır. Böylece siparişinizi malzeme tükenmeden zamanında verebilirsiniz.",
      },
    ],
    ctaTitle: "Mutfağınızdaki kâr sızıntısını bugün görünür kılın",
  },
  raporlar: {
    hero: {
      eyebrow: "Raporlar & Analiz",
      title: "İşletmenizi tahminle değil, rakamla yönetin",
      subtitle:
        "Ciro, en çok satan ürünler, ödeme dağılımı, yoğun saatler, stok ve personel performansı tek panelde. Gerçek zamanlı ve kural tabanlı; günlük satış dökümü tek tıkla CSV olarak indirilir.",
    },
    intro:
      'HummyTummy Raporlar & Analiz modülü; POS\'ta kesilen her adisyonu, QR menüden gelen her siparişi ve mutfak ekranına düşen her kalemi tek bir veri havuzunda toplar, bunları anlaşılır grafiklere ve gün sonu özetlerine dönüştürür. Böylece \\"bugün ne kadar sattık, hangi ürün tutuyor, hangi saatte yoğunlaşıyoruz, ödemelerin ne kadarı nakit ne kadarı kart\\" sorularının cevabını akşamı beklemeden, dakikalar içinde ekrandan görürsünüz. Tüm analizler net kural ve eşik tabanlı hesaplamalara dayanır; yani her rakamın nereden geldiği bellidir, kara kutu ya da sürpriz yoktur. Vardiya planlamasından menü kararlarına, stok takibinden gün sonu kapanışına kadar işletmenizin nabzını tek yerden tutarsınız.',
    blocks: [
      {
        title: "Ciro ve satış panelini gerçek zamanlı izleyin",
        body: "Günün ne kadar sattığını görmek için akşam kapanışını beklemenize gerek yok. Panel, satışlar işlendikçe canlı güncellenir; ciro özeti, işlem sayısı ve ortalama adisyon tutarı anlık olarak önünüze gelir. Saat bazlı sipariş yoğunluğuyla salonun hangi dilimlerde dolduğunu, ödeme yöntemi dağılımıyla da nakit, kart ve online tahsilatın oranını tek bakışta okursunuz. Bu veriler vardiya planlamasından mutfak hazırlığına ve masa çevirme hızına kadar günlük operasyonu somut biçimde yönlendirir.",
        bullets: [
          "Ciro özeti: günlük, haftalık ve aylık toplam satış, işlem adedi ve ortalama adisyon tutarı",
          "Saat bazlı sipariş yoğunluğu: hangi saat dilimlerinde yoğunlaştığınızı görün, vardiya ve mutfak hazırlığını buna göre kurun",
          "Ödeme yöntemi dağılımı: nakit, kart ve online (PayTR) tahsilatların oranını tek grafikte karşılaştırın",
          "Gerçek zamanlı panel: satışlar işlendikçe rakamlar akşamı beklemeden canlı güncellenir",
        ],
      },
      {
        title: "Neyin sattığını, neyin stokta eridiğini bilin",
        body: "İyi bir menü kararı sezgiyle değil veriyle alınır. En çok satan ürünler raporu, kalemleri hem adet hem ciro bazında sıralar; menüde neyi öne çıkaracağınıza, hangi ürünün masayı gerçekten döndürdüğüne, hangi kalemin çok satıp az kâr bıraktığına rakamla karar verirsiniz. Envanter raporlarıyla tüketimi ve stok hareketlerini izleyip erken biten kalemleri ve fire eğilimini önceden yakalar, müşteri raporlarıyla da düzenli misafirlerinizin sipariş ve harcama alışkanlığını tanırsınız. Çok şubeli işletmelerde aynı metrikleri şubeler arasında yan yana koyarsınız.",
        bullets: [
          "En çok satan ürünler: adet ve ciro bazında sıralamayla menü kararlarını veriye dayandırın",
          "Envanter/stok raporları: tüketim ve hareketleri izleyerek erken biten kalemleri ve fire eğilimini erkenden görün",
          "Müşteri raporları: sipariş adedi ve harcama davranışıyla düzenli misafirlerinizi tanıyın",
          "Şube bazında karşılaştırma: aynı metrikleri şubeler arasında yan yana inceleyin",
        ],
      },
      {
        title: "Gün sonunu kapatın, ekibi ve salonu ölçün",
        body: "Gün biterken kapanışı tahminle değil dökümle yapın. Gün sonu Z-raporu; günün cirosunu, işlem sayısını ve nakit/kart/online ödeme dökümünü tek bir özet halinde önünüze koyar, kasa uyumunu görmenizi kolaylaştırır. Personel performansı raporuyla kişi bazında açılan adisyonu, işlenen satışı ve ciro katkısını görür; Günlük satış dökümünü, kasa vardiyası kayıtlarını ve personel puantaj özetini CSV olarak indirip muhasebenize iletebilirsiniz; diğer raporlar panelde görüntülenir.",
        bullets: [
          "Gün sonu Z-raporu: kapanışta günün cirosunu, işlem sayısını ve ödeme dökümünü tek özette alın",
          "Personel performansı: kişi bazında açılan adisyon, işlenen satış ve ciro katkısı",
          "CSV dışa aktarım: günlük satış dökümü, kasa vardiyaları ve puantaj özeti tek tıkla indirilir",
        ],
      },
    ],
    how: {
      heading: "Raporlar & Analiz nasıl çalışır?",
      steps: [
        {
          title: "Veriler otomatik toplanır",
          body: "POS'ta kesilen adisyonlar, QR menüden gelen siparişler ve mutfak ekranına düşen kalemler arka planda tek bir veri havuzunda birleşir. Elle giriş yapmanıza ya da ayrı bir tablo tutmanıza gerek kalmaz.",
        },
        {
          title: "Tarih ve şube seçin",
          body: "Paneli günlük, haftalık veya aylık aralıkla ve şube bazında filtreleyin; işletmenin genel toplamını ya da tek bir şubeyi anında karşılaştırın.",
        },
        {
          title: "Kural tabanlı analizle görselleştirin",
          body: "Eşik ve kural tabanlı hesaplamalar rakamları grafiklere, sıralamalara ve dağılımlara dönüştürür. Yapay zeka tahmini değildir; her sayının nasıl çıktığı bellidir, hesap şeffaftır.",
        },
        {
          title: "Dışa aktarın veya gün sonu alın",
          body: "Seçtiğiniz tarih aralığının günlük satış dökümünü CSV olarak indirin ya da kapanışta gün sonu Z-raporunu tek tıkla üretip günü net biçimde kapatın.",
        },
      ],
    },
    advantages: [
      "Gerçek zamanlı panel: satışlar işlendikçe rakamlar canlı güncellenir",
      "Kural ve eşik tabanlı, şeffaf hesap; kara kutu değil",
      "Çoklu şubeyi tek ekrandan karşılaştırma",
      "Günlük satış, kasa vardiyası ve puantaj dökümlerini CSV ile dışa aktarma",
      "Tek tıkla gün sonu Z-raporu",
    ],
    faq: [
      {
        q: "Raporlar gerçek zamanlı mı, yoksa ertesi gün mü oluşuyor?",
        a: "Panel gerçek zamanlıdır; POS, QR menü ve mutfak ekranından gelen satışlar işlendikçe ciro ve grafikler canlı güncellenir. Gün sonu Z-raporunu ise kapanışta tek tıkla alırsınız.",
      },
      {
        q: "Analizlerde yapay zeka mı kullanılıyor?",
        a: "Hayır. Tüm raporlar kural ve eşik tabanlı hesaplamalara dayanır. Bir rakamın nasıl çıktığı bellidir; tahmine dayalı bir kara kutu yoktur.",
      },
      {
        q: "Birden çok şubem var, hepsini ayrı ayrı mı izlemem gerekiyor?",
        a: "Hayır. Aynı metrikleri şube bazında filtreleyebilir veya şubeleri yan yana karşılaştırabilirsiniz. İşletmenin genel toplamını da tek ekranda görürsünüz.",
      },
      {
        q: "Raporları dışa aktarabilir miyim?",
        a: "Kısmen. Günlük satış dökümü (seçtiğiniz tarih aralığı ve şube için), kapanmış kasa vardiyaları ve personel puantaj özeti CSV olarak indirilir; gün sonu Z-raporu PDF olarak alınır. Ürün, ödeme, envanter ve personel performansı raporları şimdilik yalnızca panelde görüntülenir, Excel çıktısı yoktur.",
      },
    ],
    ctaTitle: "İşletmenizi rakamlarla yönetmeye bugün başlayın",
  },
  personel: {
    hero: {
      eyebrow: "Personel Yönetimi",
      title: "Vardiyadan mesaiye, tüm ekibiniz tek panelde",
      subtitle:
        "Vardiya şablonlarıyla haftalık planı dakikalar içinde kurun, mesai giriş-çıkışını kayıt altına alın, son dakika devirlerini vardiya değişimiyle düzene sokun ve her personelin performansını somut verilerle görün. Kim ne zaman çalışıyor, kim neyi görebiliyor; hepsi net.",
    },
    intro:
      'Bir restoran ya da kafede en büyük değişkenlik personeldir: kim hangi gün, hangi saatte çalışacak; kim işe zamanında geldi; hangi vardiyada kaç kişi lazım... Bütün bunları defterle, WhatsApp gruplarıyla ya da akılda tutmaya çalışmak hem zaman kaybı hem de hata kaynağıdır. HummyTummy Personel Yönetimi, ekibinizin tamamını tek bir panelde toplar. Vardiya şablonlarıyla haftalık planı hızlıca çıkarır, mesai giriş-çıkışını kayıt altına alır, vardiya değişimlerini düzene sokar ve her personelin performansını somut verilerle takip edersiniz. Rol ve yetki tanımlarıyla da herkesin sistemde yalnızca kendi işini görmesini sağlar; kasa, rapor ve ayar gibi hassas alanları yetkisiz erişime kapatırsınız. Sonuç: daha az kafa karışıklığı, daha az "ben bu vardiyayı bilmiyordum" tartışması ve ekibiniz üzerinde gerçek kontrol.',
    blocks: [
      {
        title: "Vardiya şablonları ve haftalık plan",
        body: "Her hafta sıfırdan vardiya çizmek yerine işletmenize özel kalıplar oluşturun: sabah, akşam, hafta sonu, yoğun gün... Bir kez tanımladığınız vardiya şablonlarını haftalık plana yerleştirin, ekibin tamamının çalışma takvimini dakikalar içinde çıkarın. Kimin ne zaman çalışacağı netleşince açık kalan vardiyaları ve çakışmaları daha plan aşamasında görür, sürprizle karşılaşmazsınız.",
        bullets: [
          "Sabah, akşam ve hafta sonu gibi tekrar eden vardiyaları bir kez şablon olarak tanımlayın, her hafta yeniden kullanın",
          "Haftalık planı personel ve gün bazında tek ekranda görün, açık ya da eksik vardiyaları kaçırmayın",
          "Vardiya çakışmalarını ve fazla/eksik personeli kadro dağılmadan önce fark edin",
          "Planı ekibinizle net biçimde paylaşın, 'ben bu vardiyayı bilmiyordum' tartışmasına son verin",
        ],
      },
      {
        title: "Mesai takibi ve vardiya değişimi",
        body: "Planladığınız vardiya ile gerçekleşen çalışma her zaman birebir aynı olmaz. HummyTummy personelin mesai giriş-çıkışını kayıt altına alır; kimin ne zaman geldiğini ve hangi vardiyayı fiilen çalıştığını görürsünüz. Son dakika bir değişiklik olduğunda ise vardiya değişimi (swap) ile bir personelin vardiyasını bir başkasına devretmek, kimin kimin yerine geçtiği kayıtta kalarak ve plan bütünlüğü bozulmadan mümkün olur.",
        bullets: [
          "Giriş-çıkış kayıtlarıyla planlanan vardiya ile fiili çalışmayı yan yana görün",
          "Vardiya değişimi (swap) ile son dakika devirlerini düzen içinde yönetin, kimin kimin yerine geçtiği kayıtta kalsın",
          "Geç kalma, erken çıkış ve devamsızlıkları tahminle değil kayıt üzerinden takip edin",
          "Çalışılan saatlere dair somut kayıtla ücret ve prim hesaplarınıza sağlam bir temel oluşturun",
        ],
      },
      {
        title: "Performans ve rol/yetki yönetimi",
        body: "Ekibinizi tanımak, doğru kişiyi doğru vardiyaya koymanın ilk adımıdır. Personel performansı ekranıyla her çalışanın katkısını somut verilerle izler, güçlü ve gelişime açık tarafları görürsünüz; kararlarınızı hislere değil kayda dayandırırsınız. Rol ve yetki tanımlarıyla da (ADMIN, MANAGER, WAITER, COURIER) herkesin sistemde yalnızca işiyle ilgili alanı görmesini sağlar, hassas bölümleri yetkisiz erişime kapatırsınız.",
        bullets: [
          "Her personelin performansını somut verilerle izleyin, doğru kişiyi doğru vardiyaya yerleştirin",
          "ADMIN, MANAGER, WAITER ve COURIER rolleriyle herkese yalnızca ihtiyacı olan yetkiyi verin",
          "Kasa, raporlar ve işletme ayarları gibi hassas alanları yetkisiz personele kapatın",
          "Ekip büyüdükçe yeni personeli birkaç tıkla ekleyip rolünü anında tanımlayın",
        ],
      },
    ],
    how: {
      heading: "Personel yönetimi nasıl çalışır?",
      steps: [
        {
          title: "Personeli ekleyin ve rolünü belirleyin",
          body: "Ekibinizdeki her kişiyi sisteme ekleyin, ADMIN/MANAGER/WAITER/COURIER rollerinden uygun olanı atayın. Rol, o personelin sistemde neyi görüp neyi yönetebileceğini otomatik olarak belirler.",
        },
        {
          title: "Vardiya şablonlarınızı oluşturun",
          body: "İşletmenizin çalışma düzenine göre sabah, akşam, hafta sonu gibi tekrar eden vardiyaları bir kez tanımlayın. Bu şablonlar, haftalık planı kurarken hazır bir yapı taşı hâline gelir.",
        },
        {
          title: "Haftalık planı kurun ve paylaşın",
          body: "Şablonları personel ve günlere yerleştirerek haftalık vardiya planını dakikalar içinde çıkarın, açık kalan vardiyaları görüp tamamlayın ve planı ekibinizle netleştirin.",
        },
        {
          title: "Mesai ve performansı takip edin",
          body: "Vardiya başlayınca giriş-çıkış kayıtlarını, gerektiğinde vardiya değişimlerini ve dönem boyunca her personelin performansını tek panelden izleyin.",
        },
      ],
    },
    advantages: [
      "Haftalık vardiya planı, defter ve WhatsApp yerine tek ekranda dakikalar içinde hazır",
      "Bir kez kurduğunuz vardiya şablonlarını her hafta yeniden kullanın, sıfırdan başlamayın",
      "Mesai giriş-çıkış kayıtlarıyla kimin ne zaman çalıştığı net; tahmin ve tartışma yok",
      "Vardiya değişimini (swap) düzen içinde yönetin, son dakika devirlerinde plan bozulmasın",
      "Rol ve yetki tanımlarıyla hassas alanları koruyun, herkes yalnızca kendi işini görsün",
      "Personel performansını somut verilerle izleyip doğru kişiyi doğru vardiyaya yerleştirin",
    ],
    faq: [
      {
        q: "Vardiya planını her hafta sıfırdan mı oluşturmam gerekiyor?",
        a: "Hayır. Sabah, akşam, hafta sonu gibi tekrar eden vardiyaları bir kez şablon olarak tanımlarsınız; her hafta bu şablonları plana yerleştirerek çalışma takvimini dakikalar içinde çıkarırsınız.",
      },
      {
        q: "Personelin işe geliş-gidişini nasıl takip ediyorum?",
        a: "Mesai giriş-çıkış kayıtları üzerinden. Planladığınız vardiya ile fiilen çalışılan saatleri yan yana görür; geç kalma, erken çıkış ve devamsızlıkları tahminle değil kayıtla izlersiniz.",
      },
      {
        q: "Bir personel vardiyasını başkasına devredebilir mi?",
        a: "Evet. Vardiya değişimi (swap) özelliğiyle bir personelin vardiyası bir başkasına devredilir; kimin kimin yerine geçtiği kayıtta kalır ve haftalık planın bütünlüğü bozulmaz.",
      },
      {
        q: "Her personel sistemin tamamını görebiliyor mu?",
        a: "Hayır. ADMIN, MANAGER, WAITER ve COURIER rolleriyle herkese yalnızca işiyle ilgili yetkiyi verirsiniz. Kasa, raporlar ve işletme ayarları gibi hassas alanları yetkisiz personele kapatabilirsiniz.",
      },
      {
        q: "Personel yönetimi ücretsiz çekirdeğe dahil mi?",
        a: "Ekip ve rol yönetimi ücretsiz çekirdeğe dahildir; kullanıcı sayınız sınırsızdır. Vardiya planı, mesai takibi, vardiya değişimi ve performans ekranları ise Personel Yönetimi modülüne dahildir (yıllık, lisans ön koşuluyla). Modülü eklediğinizde bu ekranların tamamı açılır.",
      },
    ],
    ctaTitle: "Vardiya kaosuna son verin, ekibinizi tek panelden yönetin",
  },
  "musteri-sadakat": {
    hero: {
      eyebrow: "Müşteri & Sadakat",
      title: "Bir kez gelen misafiri düzenli müşteriye çevirin",
      subtitle:
        "Telefon numarasıyla tanıdığınız müşteri profili, puan kazan-harca sistemi ve kademe çarpanlarıyla misafirlerinizi tekrar tekrar masanıza getirin. Kasada da, QR menüde de aynı müşteri; aynı puan bakiyesi.",
    },
    intro:
      "Restoranların büyük çoğunluğunda kâr, yeni müşteri bulmaktan değil, gelen misafiri geri getirmekten çıkar. HummyTummy Müşteri & Sadakat modülü tam da bunun için var: her misafiri telefon numarasıyla tek bir profilde toplar, harcadıkça puan kazandırır, kademe atladıkça daha cömert davranır. Kasadaki personel bir numara girdiğinde müşterinin geçmiş siparişlerini, kademesini ve puan bakiyesini anında görür; müşteri QR menüdeki Loyalty sayfasından kendi puanını ve kademesini kendisi takip eder. Hoşgeldin bonusu, doğum günü hediyesi ve davet (referral) ödülleri de otomatik devreye girer, böylece sadakat programını her gün elle yönetmek zorunda kalmazsınız.",
    blocks: [
      {
        title:
          "Telefon numarası tek anahtar: dağınık müşteri değil, tek profil",
        body: "Müşterinizi tanımak için karmaşık bir kayıt formuna gerek yok; telefon numarası tek başına yeterli anahtardır. Personel kasada numarayı girdiğinde, o kişinin geçmiş siparişleri, toplam harcaması, kademesi ve güncel puan bakiyesi tek ekranda açılır. Aynı müşteri QR menüden sipariş verse de, salonda garsonla otursa da profil aynı kalır; POS ile QR menü ayrı iki dünya değil, tek bir müşteri kaydıdır. Bu sayede 'bu müşteri daha önce gelmiş miydi' sorusu ortadan kalkar, personel ilk günden itibaren tanıdık gibi hizmet verir.",
        bullets: [
          "Telefon numarasıyla anında müşteri eşleştirme, uzun kayıt formu yok",
          "POS ve QR menü aynı profili paylaşır; puan ve geçmiş her kanalda tutarlı",
          "Geçmiş siparişler, toplam harcama ve kademe kasada tek bakışta görünür",
          "SMS bildirimleri için açık opt-in izni; izinsiz mesaj gönderilmez",
        ],
      },
      {
        title:
          "Puan kazan, puan harca: iki kasadan aynı anda bile bozulmayan sistem",
        body: "Müşteri harcadıkça puan biriktirir, dilediğinde bu puanı hesabından düşerek kullanır. İşin kritik tarafı puanın para kadar hassas olmasıdır: aynı müşterinin puanı iki farklı kasadan ya da aynı anda hem kasadan hem QR'dan kullanılmaya çalışılırsa, sistem yarış-güvenli (Serializable) işlem yapısıyla çift harcamayı ve eksi bakiyeyi engeller. Yani '100 puanı iki yerde birden harcadı' problemi yaşanmaz. Kademe yükseldikçe puan kazanç çarpanı da artar, böylece en sadık müşteriniz her ziyaretinde biraz daha kazanır ve gelmeye devam etmek için somut bir nedeni olur.",
        bullets: [
          "Her harcamada puan kazanımı, her ziyarette puanla ödeme imkânı",
          "Yarış-güvenli (Serializable) işlem: çift harcama ve eksi bakiye imkânsız",
          "BRONZE / SILVER / GOLD / PLATINUM kademeleri, kademeye özel kazanç çarpanı",
          "Puan kuralları ve çarpanlar sizin belirlediğiniz eşiklere göre çalışır",
        ],
      },
      {
        title:
          "Geri getiren dokunuşlar: hoşgeldin, doğum günü ve davet ödülleri",
        body: "Sadakat sadece puan değil, doğru anda doğru jesttir. Yeni kaydolan müşteriye hoşgeldin bonusu otomatik tanımlanır; doğum gününde müşteriye özel bonus devreye girer ve onu 'hatırlandığını' hissettirir. Mevcut müşteri bir arkadaşını davet ettiğinde ise referral (davet) ödülüyle her iki taraf da kazanır, böylece sadık müşteriniz sizin adınıza yeni müşteri getirir. Tüm bu jestleri müşteri, QR menüdeki Loyalty sayfasından şeffaf biçimde görür: kaç puanı var, hangi kademede, bir üst kademeye ne kadar kaldı. İsteyen müşteriye, izin verdiği ölçüde SMS ile bilgilendirme de yapılır.",
        bullets: [
          "Hoşgeldin bonusu ile ilk kayıtta anında değer, doğum gününde özel bonus",
          "Referral (davet) ödülü: müşteri arkadaşını getirir, iki taraf da kazanır",
          "QR menüde Loyalty sayfası: puan, bakiye, kademe ve ilerleme müşterinin elinde",
          "Twilio/NetGSM üzerinden opt-in SMS bildirimi; sadece izin verene mesaj",
        ],
      },
    ],
    how: {
      heading: "Sadakat programı nasıl çalışır?",
      steps: [
        {
          title: "Müşteriyi telefonuyla tanımlayın",
          body: "Kasada ya da QR menüde müşteri telefon numarasını verir; sistem varsa mevcut profili açar, yoksa saniyeler içinde yeni kayıt oluşturur. SMS bildirimi için opt-in izni bu aşamada alınır.",
        },
        {
          title: "Puan kurallarını ve kademeleri ayarlayın",
          body: "Harcamaya karşılık kaç puan verileceğini, BRONZE / SILVER / GOLD / PLATINUM kademe eşiklerini ve her kademenin kazanç çarpanını kendi işletmenize göre belirlersiniz. Kural tabanlı çalışır, sürprizsizdir.",
        },
        {
          title: "Kasada ve QR'da puan kazanılıp harcansın",
          body: "Müşteri her siparişte otomatik puan kazanır, dilediğinde puanını ödemede kullanır. Aynı anda birden fazla kanaldan işlem gelse bile yarış-güvenli altyapı bakiyeyi tutarlı tutar.",
        },
        {
          title: "Bonus ve davetlerle geri getirin",
          body: "Hoşgeldin ve doğum günü bonusları otomatik işler, davet ödülleri yeni müşteri kazandırır. Müşteri kendi ilerlemesini QR menüdeki Loyalty sayfasından takip eder, siz de sadakati her gün elle yönetmezsiniz.",
        },
      ],
    },
    advantages: [
      "Tek müşteri profili: POS ve QR menü aynı puanı, aynı geçmişi paylaşır",
      "Para kadar hassas puan: yarış-güvenli işlemle çift harcama ve eksi bakiye engellenir",
      "Dört kademe (BRONZE/SILVER/GOLD/PLATINUM) ve kademeye özel kazanç çarpanı",
      "Otomatik hoşgeldin ve doğum günü bonuslarıyla geri getiren dokunuşlar",
      "Referral (davet) ödülüyle sadık müşteriniz size yeni müşteri getirir",
      "İzin (opt-in) temelli SMS bildirimi; müşteri kendi puanını QR'dan kendisi görür",
    ],
    faq: [
      {
        q: "Müşteri puanı nasıl kazanır ve nasıl harcar?",
        a: "Müşteri her harcamasında, sizin belirlediğiniz kurala göre puan kazanır. Bu puanı sonraki siparişlerinde ödemede kullanabilir. Kademesi yükseldikçe kazanç çarpanı arttığı için üst kademedeki müşteri aynı harcamadan daha fazla puan biriktirir.",
      },
      {
        q: "Kademeler (BRONZE, SILVER, GOLD, PLATINUM) neye göre belirlenir?",
        a: "Kademe eşiklerini ve her kademenin çarpanını siz tanımlarsınız; sistem müşterinin harcamasına göre kademeyi otomatik günceller. Bu tamamen sizin belirlediğiniz eşiklere dayanan kural tabanlı bir mantıktır, tahmine dayalı değildir.",
      },
      {
        q: "Aynı müşterinin puanı iki kasadan aynı anda kullanılırsa ne olur?",
        a: "Puan işlemleri yarış-güvenli (Serializable) bir işlem yapısıyla korunur. İki kasadan ya da hem kasadan hem QR'dan eşzamanlı kullanım denense bile sistem çift harcamayı ve eksi bakiyeyi engeller; müşterinin bakiyesi her zaman tutarlı kalır.",
      },
      {
        q: "Müşterilere SMS göndermek için izin gerekiyor mu?",
        a: "Evet. SMS bildirimleri opt-in temellidir; yalnızca açıkça izin veren müşteriye Twilio veya NetGSM üzerinden mesaj gönderilir. İzin vermeyen müşteriye bildirim yapılmaz.",
      },
      {
        q: "Müşteri kendi puanını ve kademesini görebilir mi?",
        a: "Evet. Müşteri QR menüdeki Loyalty sayfasından güncel puanını, bakiyesini ve hangi kademede olduğunu şeffaf biçimde görür. Böylece bir üst kademeye ne kadar kaldığını takip eder ve gelmeye devam etmek için somut bir teşvik hisseder.",
      },
    ],
    ctaTitle: "Misafirlerinizi sadık müşterilere çevirmeye bugün başlayın",
  },
  "coklu-sube": {
    hero: {
      eyebrow: "Çoklu Şube Yönetimi",
      title: "Şube sayınız artarken kontrol elinizden kaçmasın",
      subtitle:
        "İster iki şubeyle büyümeye başlayın, ister bir zincir işletin; menüden yetkilere, cihazlardan raporlara kadar her şubeyi tek hesaptan ve tek buluttan yönetin. Her şubenin kendi ekibi, kendi cihazları ve kendi rakamları tek çatı altında toplanır — hepsi görünür kalır, hiçbiri birbirine karışmaz.",
    },
    intro:
      "Bir şube açmak zordur; ikincisini, üçüncüsünü aynı standartla yönetmek daha da zordur. Her şube için ayrı hesap, ayrı Excel ve ayrı WhatsApp grubu derken hangi şubede ne olduğunu takip etmek imkânsız hâle gelir. HummyTummy'nin Çoklu Şube modülü tam da bu dağınıklığı ortadan kaldırmak için tasarlandı: tüm şubeleriniz tek hesabın altında toplanır; menünüzü merkezden bir kez kurarsınız ve bütün şubeler aynı menüyle çalışır, her şube ise kendi masalarını, ekibini, stoğunu, cihazlarını ve raporlarını taşır; siz ise yönetici panelinden hepsine tek bakışta hâkim olursunuz. İşletme sahibi olarak bütün şubeleri görürsünüz; sahadaki garson, mutfak ve kurye yalnızca kendi şubesini görür. Böylece büyürken standardınızı korur, verileri karıştırmaz ve yeni şube açtığınızda aynı düzeni dakikalar içinde yeniden kurarsınız.",
    blocks: [
      {
        title: "Tek hesap, merkezi menü, şube bazlı yetki ve raporlama",
        body: "Bütün şubeleriniz aynı hesabın altında yaşar ama verileri birbirine karışmaz. Menü, kategoriler ve fiyatlar merkezden yönetilir ve tüm şubelerde ortaktır; her şubenin ise kendi masaları, siparişleri, stoğu ve ekibi vardır; yetkiler hem role hem de şubeye göre ayrılır. Sahip ve yönetici tüm şubeleri görüp aralarında tek tıkla geçerken; garson, mutfak ve kurye yalnızca bağlı olduğu şubenin ekranıyla çalışır. Şube kısıtlı bir müdür ise yalnızca kendisine atanan şubeleri görür, diğerlerinin cirosuna ya da personeline erişemez. Bu ayrım hem veriyi güvende tutar hem de her yöneticinin yalnızca kendi işine odaklanmasını sağlar. Ciroyu, sipariş adedini ve şube performansını hem tek tek hem de şubeler arası karşılaştırmalı okursunuz.",
        bullets: [
          "Sahip ve yönetici tüm şubeleri görür; garson, mutfak, kurye ve şube müdürü yalnızca yetkili olduğu şubeye erişir",
          "Menü ve fiyatlar merkezden yönetilir, tüm şubelerde ortaktır; masalar, siparişler, stok ve personel her şubede ayrıdır",
          "Şube bazında ciro, sipariş adedi ve performans; şubeleri yan yana karşılaştıran raporlar",
          "Şubeler arası geçiş tek tık — çıkış yapıp yeniden giriş yapmaya gerek yok",
        ],
      },
      {
        title: "Şube bazlı cihaz ve ağ merkezi: Cihazlar, topoloji ve sağlık",
        body: "Her şubenin kendi Cihazlar merkezi vardır; o şubeye ait tüm donanımı tek ekrandan görürsünüz. Şube içi ağ topolojisi görsel olarak çıkarılır: yerel köprü ajanları, her köprünün arkasındaki cihazlar ve buluta doğrudan bağlı cihazlar aynı haritada belirir; hangi yazıcının hangi köprüye bağlı olduğunu bir bakışta anlarsınız. Cihazlar düzenli aralıklarla (yaklaşık 10 saniyede bir) sinyal — heartbeat — gönderir; sinyali kesilen cihaz kısa bir bekleme penceresinin ardından otomatik olarak 'çevrimdışı' işaretlenir. Böylece bir fiş yazıcısı ya da ekran sustuğunda haberiniz, müşteri masaya oturmadan olur. Her şubenin bir sağlık skoru vardır: renkli durum rozeti ve puanıyla hangi şubede sorun olduğunu tek bakışta görür, sahaya gitmeden önce nereye bakacağınızı bilirsiniz.",
        bullets: [
          "Şube içi ağ topolojisi: köprü ajanları, arkasındaki cihazlar ve buluta doğrudan bağlı cihazlar tek haritada",
          "Canlı durum: düzenli heartbeat ile çevrimiçi/çevrimdışı takibi; sinyali kesilen cihaz otomatik işaretlenir",
          "Şube sağlık skoru: renkli durum rozeti ve puanla sorunlu şubeyi anında tespit",
          "ESC/POS fiş yazıcıları tanımlanır ve doğru şubeyle eşlenir",
        ],
      },
      {
        title: "Yerel köprü ajanı ve masaüstü kurulum uygulaması",
        body: "Şubelerinizdeki fiş yazıcıları ve diğer cihazlar, o şubede çalışan yerel köprü ajanı üzerinden buluta bağlanır. Sipariş fişleri şube içi ağdan yazıcıya iletildiği için basım yereldir ve hızlıdır; internet bir an yavaşlasa bile fişler şube ağında akmaya devam eder. Kurulumu ise masaüstü uygulaması üstlenir: Windows, macOS ve Linux üzerinde çalışan uygulamayla cihazlarınızı tek seferlik eşleme koduyla güvenli biçimde bağlar, provizyonu dakikalar içinde tamamlarsınız. Yeni bir şube açtığınızda aynı adımları izler, kurulumu bir şablon gibi çoğaltırsınız — her şubede sıfırdan uğraşmaz, aynı düzeni tekrar tekrar kurarsınız.",
        bullets: [
          "Yerel köprü ajanı sipariş fişlerini şube içi ağdan ESC/POS yazıcıya iletir",
          "Masaüstü kurulum uygulaması Windows, macOS ve Linux'ta çalışır",
          "Cihazlar tek seferlik eşleme koduyla güvenli şekilde bağlanır",
          "Yeni şube açılışında aynı kurulumu tekrarlayarak düzeni hızla çoğaltın",
        ],
      },
    ],
    how: {
      heading: "Çoklu şube kurulumu nasıl çalışır?",
      steps: [
        {
          title: "Şubelerinizi tanımlayın",
          body: "Tek hesabınızın altında her şubeyi adı ve konumuyla oluşturun; merkezde kurduğunuz menü yeni şubede de hazır olur. Her yeni şube, kendi cirosu ve cihazlarıyla anında panele eklenir.",
        },
        {
          title: "Ekibi ve yetkileri şubeye atayın",
          body: "Personeli rolüne göre (garson, mutfak, kurye, şube müdürü) ilgili şubeye bağlayın. Saha ekibi yalnızca kendi şubesini görür; yönetici ve sahip tüm şubelere erişir.",
        },
        {
          title: "Cihazları masaüstü uygulamayla eşleyin",
          body: "Masaüstü kurulum uygulamasını şubeye kurun, yerel köprü ajanını başlatın ve fiş yazıcılarını tek seferlik eşleme koduyla bağlayın. Cihazlar birkaç dakikada devreye girer.",
        },
        {
          title: "Tek panelden yönetin ve raporlayın",
          body: "Artık tüm şubeleri tek ekrandan izler, cihaz sağlığını canlı takip eder ve şube bazlı raporları karşılaştırmalı okursunuz. Şubeler arası geçiş yalnızca tek tık.",
        },
      ],
    },
    advantages: [
      "Tüm şubeler tek hesap ve tek panelde — dağınık, kopuk kurulumlara son",
      "Şube bazlı rol ve yetki sayesinde ekipler ve veriler birbirine karışmaz",
      "Şube içi ağ topolojisi ve canlı cihaz sağlığı tek ekranda görünür",
      "Sinyali kesilen yazıcı veya ekran otomatik 'çevrimdışı' işaretlenir — sürprizi masada yaşamazsınız",
      "Yerel köprü ajanıyla şube içi ağdan hızlı ve kesintiye dayanıklı fiş basımı",
      "Masaüstü kurulum uygulamasıyla yeni şubeyi dakikalar içinde ayağa kaldırın",
    ],
    faq: [
      {
        q: "Kaç şube ekleyebilirim?",
        a: "Tüm şubelerinizi tek hesabın altında yönetebilirsiniz. Şube paneli ücretsiz çekirdeğe dahildir ve ilk şubeniz ücretsizdir; sonraki her şubeyi yıllık Ek Şube kalemiyle (lisans ön koşuluyla) adet adet eklersiniz — 100 şubeye kadar.",
      },
      {
        q: "Bir şubedeki personel diğer şubelerin verilerini görebilir mi?",
        a: "Hayır. Garson, mutfak ve kurye yalnızca bağlı olduğu şubeyi görür; şube kısıtlı bir müdür de yalnızca kendisine atanan şubelere erişir. Tüm şubeleri görüp aralarında geçiş yapma yetkisi yalnızca sahip ve yöneticidedir.",
      },
      {
        q: "Bir şubedeki cihazların çevrimiçi olup olmadığını nasıl anlarım?",
        a: "Her şubenin Cihazlar merkezinden durumu canlı izlersiniz. Cihazlar düzenli aralıklarla sinyal gönderir; sinyali kesilen cihaz otomatik olarak 'çevrimdışı' işaretlenir ve şubenin sağlık skoruna yansır.",
      },
      {
        q: "Yeni bir şube açarken ne yapmam gerekir?",
        a: "Şubeyi panelde tanımlayın, ekibi ve yetkileri atayın, ardından masaüstü kurulum uygulamasıyla cihazları eşleyin. Aynı adımları tekrarlayarak kurulumu her yeni şubede hızla çoğaltırsınız.",
      },
      {
        q: "Her şubede menü aynı olmak zorunda mı?",
        a: "Şu an evet. Ürünler, kategoriler ve fiyatlar merkezden yönetilir ve bütün şubelerde ortak kullanılır; şubeye özel fiyat ya da bir ürünü yalnızca tek şubede kapatma henüz yok. Masalar, siparişler, stok, personel, cihazlar ve raporlar ise her şubede ayrıdır.",
      },
    ],
    ctaTitle: "Tüm şubelerinizi tek panelden yönetmeye bugün başlayın",
  },
  entegrasyonlar: {
    hero: {
      eyebrow: "Entegrasyonlar",
      title: "Tüm sipariş kanallarınız ve sistemleriniz tek panelde birleşsin",
      subtitle:
        "Yemeksepeti, Getir, Trendyol Yemek ve Migros Yemek'ten gelen paket siparişler (platform onayları sürüyor, ön kayıt açık), e-Fatura entegratörünüz, partner ekranlarınız ve online tahsilat aynı çatı altında. Ayrı tabletler, elle yeniden giriş ve dağınık sistemler yerine tek, düzenli bir akış.",
    },
    intro:
      "Bir restoran artık tek bir kanaldan yönetilmiyor: paket siparişler ayrı ayrı teslimat platformlarından geliyor, muhasebe e-fatura entegratörünüz üzerinden yürüyor, online ödemeler ayrı bir kanaldan tahsil ediliyor. HummyTummy Entegrasyonlar modülü bu dağınık akışı tek yerde toplar. Her platformun kendi tabletini önünde personel koşturmak, gelen siparişi elle POS'a yeniden girmek ya da her sistem için ayrı takip tutmak yerine; siparişler otomatik olarak sisteme düşer, doğru şubeye yönlendirilir ve mutfak ekranınıza işlenir. Teslimat platformlarını, e-Fatura/e-Arşiv sağlayıcılarını, partner ekranlarını ve masadan ödeme için kendi PayTR/iyzico hesabınızı tek panelden bağlar, açar-kapatır ve izlersiniz.",
    blocks: [
      {
        title: "Dört teslimat platformu, tek paket, tek sipariş paneli",
        body: "Yemeksepeti, Getir, Trendyol Yemek ve Migros Yemek dördü birden tek bir yıllık kalemde gelir: Paket Servis Entegrasyonları (lisans ön koşuluyla). Platformların entegrasyon onay süreci devam ediyor; bu sürede paket yalnızca ücretsiz ön kayıtla ve Kurucu İşletme paketinin içinde alınabilir, onay gelen platform hesabınızda kendiliğinden açılır. Platform başına ayrı ücret yoktur; hangisini kullanıyorsanız aynı paketle açarsınız. Her platformun ayrı tabletine bakıp siparişi elle adisyona geçirmek yerine, bağladığınız kanallardan gelen siparişler HummyTummy'nin tek paneline akar; otomatik olarak sisteme düşer ve mutfak ekranına işlenir. Çok şubeli işletmelerde her şube kendi platform hesaplarıyla eşleşir, böylece gelen her sipariş ait olduğu şubenin mutfağına yönlendirilir. Entegrasyonu canlıya almadan önce sandbox simülatörüyle tüm akışı gerçek sipariş göndermeden deneyebilir, her şeyin doğru çalıştığını görebilirsiniz. Semt entegrasyonu yakında geliyor ve pakete ücretsiz dahil edilecek.",
        bullets: [
          "Yemeksepeti, Getir, Trendyol Yemek ve Migros Yemek tek pakette (platform onayları sürüyor, ön kayıt açık)",
          "Bağladığınız platformların siparişi tek panelde birleşir; elle yeniden giriş yok",
          "Çok şubeli eşleştirme: her sipariş doğru şubenin mutfağına düşer",
          "Sandbox simülatörüyle canlıya geçmeden uçtan uca test",
        ],
      },
      {
        title: "e-Fatura / e-Arşiv: mevcut entegratörünüz üzerinden",
        body: "HummyTummy; Nilvera, Paraşüt, Foriba ve Logo ile e-Fatura / e-Arşiv entegrasyon altyapısına sahiptir. Turnkey bir kutu değildir: hangi entegratörle çalıştığınızı ve erişim bilgilerinizi sağlayıcı olarak tanımladığınızda, ödemesi tamamlanmış siparişler için belge oluşturma akışı devreye girer. Entegrasyon güvenlik gereği varsayılan olarak kapalı gelir; siz sağlayıcınızı bağlayana kadar hiçbir belge üretilmez, böylece yanlış yapılandırmadan kaynaklı hatalı fatura riski olmaz. Bu sayede muhasebe tarafını zaten kullandığınız e-fatura entegratörünüz üzerinden yürütür, ikinci bir sisteme veri kopyalamaktan kurtulursunuz.",
        bullets: [
          "Nilvera, Paraşüt, Foriba ve Logo için hazır entegrasyon altyapısı",
          "Belge akışı, ödemesi tamamlanmış siparişler için çalışır",
          "Varsayılan kapalı: sağlayıcı tanımlanana kadar belge üretilmez",
          "Muhasebeyi mevcut entegratörünüz üzerinden yürütün, çift veri girişi olmaz",
        ],
      },
      {
        title: "Partner Ekran API'si ve kendi hesabınıza online tahsilat",
        body: "Masa tabletlerini, self-servis ekranları ya da üçüncü taraf gösterim cihazlarını sisteme bağlamak için kapsamlı bir Partner Ekran API'si sunulur. Her ekran, ana API anahtarınızdan türetilen ve yalnızca ihtiyaç duyduğu yetkileri (scope) taşıyan kendi oturum token'ıyla çalışır. Bir ekranın token'ı asla anahtarın sahip olmadığı bir yetkiyi kazanamaz; böylece salonunuzdaki her cihaz sınırlı ve denetlenebilir bir erişimle çalışır. Online tahsilat tarafında ise kendi PayTR veya iyzico hesabınızı bağlarsınız: müşteri ödemesi doğrudan sizin hesabınıza geçer ve tahsilat onaylanmadan işlem tamamlanmaz.",
        bullets: [
          "Partner Ekran API'si ile masa tabletlerini ve 3. taraf ekranları bağlayın",
          "Ekran başına kapsam (scope) sınırlı token, her zaman ana anahtarın alt kümesi",
          "Bir ekran, anahtarın taşımadığı bir yetkiyi asla kazanamaz",
          "Kendi PayTR/iyzico hesabınıza online tahsilat; ödeme onaylanmadan işlem tamamlanmaz",
        ],
      },
    ],
    how: {
      heading: "Entegrasyonlar nasıl çalışır?",
      steps: [
        {
          title: "Bağlayın",
          body: "Panelden çalışmak istediğiniz teslimat platformunu ya da e-fatura sağlayıcısını seçip erişim bilgilerinizi girin. Çok şubeli iseniz her şubeyi kendi platform hesabıyla eşleştirin.",
        },
        {
          title: "Test edin",
          body: "Teslimat entegrasyonlarını sandbox simülatörüyle deneyin. Gerçek sipariş göndermeden, siparişin doğru şubeye ve mutfak ekranına düştüğünü görün.",
        },
        {
          title: "Canlıya alın",
          body: "Entegrasyonu açtığınızda siparişler tek panele akmaya başlar; sağlayıcınız tanımlıysa ödemesi tamamlanmış siparişler için belge akışı devreye girer.",
        },
        {
          title: "Yönetin",
          body: "Tüm platformları ve ekranları tek yerden izleyin; gerektiğinde bir entegrasyonu kapatın ya da ekran token'larının yetkilerini güncelleyin.",
        },
      ],
    },
    advantages: [
      "Dört teslimat platformu tek panelde (platform onayları sürüyor, ön kayıt açık), tablet karmaşasına son",
      "Çok şubeli mimari: her sipariş otomatik olarak doğru şubeye",
      "Sandbox simülatörüyle canlıya geçmeden risksiz test",
      "e-Fatura / e-Arşiv için Nilvera, Paraşüt, Foriba ve Logo altyapısı",
      "Kapsam sınırlı ekran token'larıyla güvenli üçüncü taraf erişimi",
      "Kendi PayTR/iyzico hesabınıza online tahsilat, ödeme onayına bağlı işlem",
    ],
    faq: [
      {
        q: "Hangi teslimat platformları destekleniyor?",
        a: "Yemeksepeti, Getir, Trendyol Yemek ve Migros Yemek. Gelen siparişler tek panelde birleşir. Platformların entegrasyon onay süreci devam ediyor; şu an ücretsiz ön kayıt alıyoruz ve onay gelen platformu hesabınızda kendiliğinden açıyoruz. Dördü tek bir yıllık kalemde satılır: Paket Servis Entegrasyonları (lisans ön koşuluyla) — platform başına ayrı ücret yoktur. Semt yakında, ücretsiz.",
      },
      {
        q: "Siparişleri elle POS'a yeniden girmem gerekir mi?",
        a: "Hayır. Bağlı platformlardan gelen siparişler otomatik olarak sisteme düşer ve mutfak ekranına işlenir; ayrı tabletlerde takip edip yeniden yazmanıza gerek kalmaz.",
      },
      {
        q: "e-Fatura otomatik mi kesiliyor?",
        a: "Turnkey değildir; önce Nilvera, Paraşüt, Foriba veya Logo'dan birini sağlayıcı olarak tanımlamanız gerekir. Tanımladığınızda ödemesi tamamlanmış siparişler için belge akışı çalışır. Entegrasyon varsayılan kapalı gelir, siz bağlayana kadar hiçbir belge üretilmez.",
      },
      {
        q: "Çok şubeli işletmede nasıl çalışıyor?",
        a: "Her şube kendi platform hesaplarıyla eşlenir. Gelen sipariş otomatik olarak ait olduğu şubenin paneline ve mutfak ekranına yönlendirilir.",
      },
      {
        q: "Canlıya geçmeden test edebilir miyim?",
        a: "Evet. Teslimat entegrasyonları için sandbox simülatörü sayesinde gerçek sipariş göndermeden tüm akışı deneyebilir, canlıya güvenle geçersiniz.",
      },
    ],
    ctaTitle:
      "Tüm sipariş kanallarınızı ve sistemlerinizi tek çatı altında toplayın",
  },
  "e-fatura": {
    hero: {
      eyebrow: "e-Fatura & e-Dönüşüm",
      title: "Ödenen siparişin faturası, elle uğraşmadan hazırlansın",
      subtitle:
        "Nilvera, Paraşüt, Foriba ve Logo entegrasyonlarıyla e-Fatura ve e-Arşiv. Ödenen her sipariş satış faturasına dönüşür, KDV satır bazlı hesaplanır ve fatura kendi muhasebe sağlayıcınız üzerinden kesilir — kasada ayrıca fatura yazmak zorunda kalmadan.",
    },
    intro:
      'HummyTummy e-Fatura & e-Dönüşüm modülü, POS\'ta ödemesi tamamlanan siparişi bir satış faturasına dönüştürür ve bu faturayı bağladığınız muhasebe sağlayıcısı üzerinden e-Fatura ya da e-Arşiv olarak keser. Her satır kaleminin KDV oranı (%0, %1, %10 veya %20) yerleşik olarak hesaplanır; unvan, VKN ve vergi dairesi gibi şirket bilgileriniz faturaya işlenir. Bu bir "anahtar teslim" sihir değil, kendi Nilvera, Paraşüt, Foriba veya Logo hesabınıza bağlanan gerçek bir entegrasyondur: Ayarlar → Muhasebe ekranında sağlayıcı seçilene kadar modül varsayılan olarak kapalıdır (NONE). Sağlayıcınızı tanımladığınız andan itibaren satıştan faturaya olan yol kesintisiz akar, muhasebeye ikinci kez elle giriş yapma derdi ortadan kalkar.',
    blocks: [
      {
        title: "Ödemeden faturaya tek ve kesintisiz akış",
        body: "Bir sipariş POS'ta tahsil edildiğinde, kalemleriyle birlikte otomatik olarak bir satış faturasına dönüşür. Her ürün kendi KDV oranıyla satıra işlenir, ara toplam ve vergi tutarları hesaplanır; siz ayrı bir programda faturayı yeniden yazmazsınız. Fatura sağlayıcınıza iletildikçe durumu (taslak, kesildi, gönderildi, iptal) sistem içinde takip edilir; böylece hangi siparişin faturası çıktı, hangisi beklemede tek bakışta görürsünüz. Dilerseniz her ödenen siparişte fatura üretimini ve sağlayıcıya senkronizasyonu isteğe bağlı olarak açık tutar, uçtan uca akışı tek dokunuşla kurarsınız.",
        bullets: [
          "Ödenen sipariş → satış faturası: kalemler, adet ve tutarlar siparişten birebir taşınır, çift veri girişi olmaz",
          "Fatura durumu izleme: taslak / kesildi / gönderildi / iptal aşamalarını sipariş bazında takip edin",
          "İsteğe bağlı otomatik senkronizasyon: sağlayıcı bağlıyken faturaların üretimini ve gönderimini tek ayarla açın",
          "Satış ve iade ayrımı: normal satış faturasının yanında iade işlemleri için iade faturası desteği",
        ],
      },
      {
        title: "KDV hesabı yerleşik, muhasebeyle her zaman uyumlu",
        body: "Vergi hesabını modül üstlenir. Her menü kalemi kendi KDV oranıyla (%0, %1, %10, %20) tutulur ve faturada satır bazında doğru vergiyle görünür; varsayılan oran %10'dur ve ürün bazında değiştirilebilir. Faturaya işlenecek şirket bilgileri — ticari unvan, vergi kimlik numarası, vergi dairesi ve adres — Ayarlar → Muhasebe'de bir kez tanımlanır ve her faturaya tutarlı biçimde yansır. Böylece muhasebecinize giden belge, oranları ve künyesi doğru, düzeltme gerektirmeyen bir fatura olur.",
        bullets: [
          "Satır bazlı KDV: %0 / %1 / %10 / %20 oranları ürün bazında yerleşik hesaplanır (varsayılan %10)",
          "Şirket künyesi: unvan, VKN, vergi dairesi ve adres bir kez tanımlanır, her faturaya işlenir",
          "e-Fatura ve e-Arşiv: mükellef olan ve olmayan alıcılar için ilgili belge sağlayıcı üzerinden kesilir",
          "Muhasebe senkronizasyonu: kesilen faturalar sağlayıcı hesabınıza aktarılır, gün sonu mutabakatı kolaylaşır",
        ],
      },
      {
        title: "Kendi sağlayıcınıza bağlanın: Nilvera, Paraşüt, Foriba, Logo",
        body: "Modül, hazır bir e-Fatura kontörü satmaz; sizin mevcut Nilvera, Paraşüt, Foriba veya Logo hesabınıza bağlanır. Ayarlar → Muhasebe ekranında sağlayıcıyı seçer, o sağlayıcının kimlik bilgilerini (ör. Paraşüt için firma ve API bilgileri) girersiniz (Nilvera için yalnızca panelinizden ürettiğiniz API anahtarı yeterlidir). Mevcut hesabınızı bağlarız, kontörü ikinci kez ödemezsiniz; entegratörünüz yoksa hesap açılışında yardımcı oluruz. Sağlayıcı seçilmeden modül kapalıdır (NONE), yani hiçbir fatura sessizce dışarı çıkmaz. Sağlayıcınızı ileride değiştirirseniz, sistem faturaları yeni sağlayıcıya yeniden senkronize eder ve aynı faturanın iki kez kesilmesini önleyecek şekilde çalışır — mükerrer fatura riskini taşımazsınız.",
        bullets: [
          "Dört sağlayıcı seçeneği: Nilvera, Paraşüt, Foriba ve Logo — kendi hesabınızın kimlik bilgileriyle",
          "Varsayılan kapalı (NONE): sağlayıcı tanımlanana kadar hiçbir fatura otomatik gönderilmez",
          "Sağlayıcı değişimine dayanıklı: sağlayıcı değiştiğinde faturalar yeniden senkronize edilir",
          "Mükerrer faturaya karşı korumalı: aynı satış için ikinci bir fatura kesilmesini engelleyen senkron mantığı",
        ],
      },
    ],
    how: {
      heading: "e-Fatura & e-Dönüşüm nasıl çalışır?",
      steps: [
        {
          title: "Sağlayıcınızı bağlayın",
          body: "Ayarlar → Muhasebe ekranından Nilvera, Paraşüt, Foriba veya Logo'yu seçin ve ilgili sağlayıcının kimlik bilgilerini girin. Sağlayıcı seçilene kadar modül kapalı (NONE) kalır; hiçbir fatura kendiliğinden gönderilmez.",
        },
        {
          title: "Şirket ve vergi bilgilerinizi tanımlayın",
          body: "Ticari unvan, vergi kimlik numarası, vergi dairesi ve adres bilgilerinizi bir kez girin. Bu künye kesilen her faturaya tutarlı biçimde işlenir; ürünlerin KDV oranları da yerleşik olarak hazırdır.",
        },
        {
          title: "Sipariş ödendiğinde fatura oluşsun",
          body: "POS'ta ödemesi tamamlanan sipariş, kalemleri ve satır bazlı KDV'siyle birlikte bir satış faturasına dönüşür. İade işlemleri için ise iade faturası hazırlanır.",
        },
        {
          title: "Sağlayıcı üzerinden kesilsin ve izlensin",
          body: "Fatura, bağladığınız sağlayıcı üzerinden e-Fatura veya e-Arşiv olarak kesilir. Durumunu (kesildi / gönderildi / iptal) sistem içinden takip eder, muhasebe tarafıyla mutabık kalırsınız.",
        },
      ],
    },
    advantages: [
      "Ödemeden faturaya kesintisiz akış: ödenen sipariş, çift giriş olmadan satış faturasına dönüşür",
      "Nilvera, Paraşüt, Foriba ve Logo entegrasyonu — kendi muhasebe hesabınıza bağlanır",
      "Satır bazlı KDV (%0 / %1 / %10 / %20) yerleşik hesaplanır, varsayılan %10",
      "e-Fatura ve e-Arşiv ile satış ve iade faturası desteği",
      "Varsayılan kapalı (NONE): sağlayıcı tanımlanana kadar hiçbir fatura sessizce gönderilmez",
      "Sağlayıcı değişiminde yeniden senkronizasyon ve mükerrer faturaya karşı koruma",
    ],
    faq: [
      {
        q: "Bu modül anahtar teslim mi çalışıyor, ayrıca bir muhasebe hesabı gerekiyor mu?",
        a: "Anahtar teslim değildir; kendi Nilvera, Paraşüt, Foriba veya Logo hesabınıza bağlanan bir entegrasyondur. Ayarlar → Muhasebe ekranında sağlayıcınızı seçip kimlik bilgilerinizi girdiğinizde çalışır. Sağlayıcı tanımlanana kadar modül kapalıdır (NONE).",
      },
      {
        q: "Hangi e-Dönüşüm sağlayıcılarını destekliyorsunuz?",
        a: "Nilvera, Paraşüt, Foriba ve Logo entegrasyonları mevcuttur. Varsayılan ayar NONE'dır, yani modül kapalı gelir; hangi sağlayıcıyla çalışacağınızı siz seçersiniz.",
      },
      {
        q: "e-Fatura mükellefi değilim, yine de belge kesebilir miyim?",
        a: "Evet. Mükellef alıcılar için e-Fatura, mükellef olmayanlar için e-Arşiv fatura, seçtiğiniz sağlayıcı üzerinden kesilir. Belge tipi karşı tarafın durumuna göre yönlendirilir.",
      },
      {
        q: "KDV oranları nasıl hesaplanıyor?",
        a: "KDV, fatura satırı bazında hesaplanır ve %0, %1, %10 ile %20 oranlarını destekler; varsayılan oran %10'dur ve ürün bazında ayarlanabilir. Böylece faturadaki her kalem doğru vergiyle görünür.",
      },
      {
        q: "Aynı sipariş için yanlışlıkla iki kez fatura kesilir mi?",
        a: "Hayır. Senkronizasyon mantığı, aynı satış için ikinci bir faturanın kesilmesini engelleyecek şekilde çalışır. Sağlayıcınızı değiştirseniz bile faturalar mükerrer belge oluşturmadan yeni sağlayıcıya yeniden senkronize edilir.",
      },
    ],
    ctaTitle: "Satıştan faturaya tek akışı bugün kurun",
  },
  donanim: {
    hero: {
      eyebrow: "Donanım & Cihaz Ağı",
      title:
        "Mutfak yazıcısından masaüstü kasaya kadar tüm cihazlarınız tek ağda, tek panelde",
      subtitle:
        "Termal fiş ve mutfak fişi yazıcılarınızı, masaüstü kasanızı ve ağınızdaki tüm cihazları HummyTummy'ye bağlayın. Türkçe karakterler bozulmadan bassın, NAT arkasındaki cihazlar bulutla konuşsun, her cihazın kalp atışını (heartbeat) şube bazlı tek ekrandan izleyin.",
    },
    intro:
      'Bir restoranın gerçek dünyası kablolar, yazıcılar, kasalar ve ağ cihazlarından oluşur; yazılım ne kadar iyi olursa olsun, mutfağa fiş düşmüyorsa sipariş yok demektir. HummyTummy Donanım & Cihaz Ağı modülü tam bu köprüyü kurar: ESC/POS termal yazıcılarınızı bulut fiş tasarımcısıyla eşleştirir, masaüstü uygulamasıyla Bluetooth, seri ve ağ yazıcılarını doğrudan sürer, cihazlarınızı bir "device-mesh" ağı içinde kayıt altına alıp izler. Her fiş, her mutfak fişi ve her komut idempotent bir komut kuyruğundan geçer; yani ağ koptuğunda ve yeniden bağlandığında aynı fiş iki kez basılmaz, mali ve tahsilat komutları (NON_RETRYABLE) yanlışlıkla tekrarlanmaz. Şubelerinizin cihaz envanterini, ağ topolojisini ve sağlık durumunu tek merkezden görür; bir yazıcının çevrimdışı kaldığını, saatlerce fiş kaybettikten sonra değil, kalp atışı kesildiği an fark edersiniz.',
    blocks: [
      {
        title: "Türkçe basan ESC/POS fiş ve mutfak fişi yazıcıları",
        body: "Fiş yazıcısı restoranın en kritik donanımıdır; müşteri fişi, mutfak fişi ve bar fişi buradan çıkar. HummyTummy'nin bulut fiş tasarımcısı ESC/POS komutlarını CP857 Türkçe kod sayfasıyla üretir, böylece ç, ğ, ş, ı, ö, ü karakterleri kutu ya da soru işareti olarak değil, olması gerektiği gibi basılır. Masaüstü uygulamasının içindeki Rust tabanlı yerel köprü sürücüsü yazıcıyı doğrudan sürer; kağıt boyutu, logo, satır genişliği ve kesme davranışı sizin donanımınıza göre ayarlanır.",
        bullets: [
          "Epson TM ve Star TSP başta olmak üzere yaygın ESC/POS termal yazıcı aileleriyle uyumlu",
          "TCP 9100 (ağ), USB ve seri (RS-232) bağlantı yöntemlerinin üçünü de destekler",
          "CP857 Türkçe kod sayfasıyla ç/ğ/ş/ı/ö/ü karakterleri fişte bozulmadan basılır",
          "Müşteri fişi ile mutfak/bar fişini ayrı yazıcılara yönlendirin; her istasyon kendi kağıdını alsın",
        ],
      },
      {
        title:
          "Device-mesh: cihaz kaydı, kalp atışı ve idempotent komut kuyruğu",
        body: "Modülün kalbi, cihazlarınızı tek bir ağ (device-mesh) altında toplayan kayıt ve komut altyapısıdır. Her yazıcı, her masaüstü kasa ve her ajan sisteme kaydolur, eşleştirilir ve düzenli kalp atışı (heartbeat) göndererek çevrimiçi olduğunu bildirir. Bir cihaza gönderilen her iş, doğrudan değil, idempotent bir komut kuyruğundan geçer: bağlantı bir an koparsa iş kaybolmaz, tekrar bağlanınca kaldığı yerden devam eder ama asla iki kez uygulanmaz. Mali ve tahsilat türü komutlar NON_RETRYABLE olarak işaretlenir; yani otomatik tekrar denemeyle yanlışlıkla ikinci kez tetiklenmezler.",
        bullets: [
          "Cihaz kayıt, eşleştirme ve heartbeat ile her cihazın çevrimiçi/çevrimdışı durumu net",
          "Idempotent komut kuyruğu ağ kesintisinde fişin ne kaybolmasına ne de mükerrer basılmasına izin verir",
          "Mali/tahsilat komutları NON_RETRYABLE işaretiyle korunur, körlemesine tekrar denenmez",
          "On-prem yerel köprü ajanı, NAT/güvenlik duvarı arkasındaki cihazları buluta güvenle bağlar",
        ],
      },
      {
        title: "Masaüstü uygulaması ve şube bazlı cihaz & ağ merkezi",
        body: "Tarayıcı bir yazıcıyı doğrudan süremez; gerçek donanıma erişim için işletim sistemi düzeyinde bir uygulama gerekir. HummyTummy'nin Tauri tabanlı masaüstü uygulaması bu işi yapar: Bluetooth, seri ve ağ üzerindeki termal yazıcılara gerçek anlamda erişir ve bunları buluttaki hesabınıza köprüler. Yönetim tarafında ise her şube için ayrı bir cihaz & ağ merkezi vardır; Cihazlar listesi, ağ topolojisi ve sağlık göstergeleri tek ekranda toplanır. Hangi şubede kaç yazıcı var, hangisi son 30 saniyedir sessiz, hangi cihaz eşleşmeyi bekliyor; hepsi tek bakışta görünür.",
        bullets: [
          "Tauri masaüstü uygulaması Bluetooth, seri ve ağ termal yazıcılarına gerçek erişim sağlar",
          "Şube başına Cihazlar + ağ topolojisi + sağlık durumu tek merkezde toplanır",
          "Çevrimdışı düşen bir yazıcıyı kalp atışı kesildiği an fark edin, fiş kaybederek değil",
          "Çok şubeli işletmelerde her şubenin donanım envanteri kendi hub'ında ayrı ayrı yönetilir",
        ],
      },
    ],
    how: {
      heading: "Cihaz ağınızı 4 adımda kurun",
      steps: [
        {
          title: "Masaüstü ajanını veya yerel köprüyü kurun",
          body: "Kasanızın bulunduğu bilgisayara HummyTummy masaüstü uygulamasını (Tauri) veya on-prem yerel köprü ajanını kurun. Bu ajan, buluttaki hesabınızla NAT/güvenlik duvarı arkasındaki fiziksel cihazlar arasındaki güvenli köprüyü oluşturur.",
        },
        {
          title: "Cihazı kaydedin ve eşleştirin",
          body: "Yazıcınızı USB, seri ya da TCP 9100 ağ bağlantısıyla tanıtın; cihaz device-mesh'e kaydolur, eşleştirilir ve kalp atışı göndermeye başlar. Şube bazlı cihaz merkezinde anında çevrimiçi olarak görünür.",
        },
        {
          title: "Fiş şablonunu ve yönlendirmeyi ayarlayın",
          body: "Bulut fiş tasarımcısında logonuzu, kağıt genişliğini ve CP857 Türkçe basımını ayarlayın. Müşteri fişini, mutfak fişini ve bar fişini hangi yazıcının basacağını belirleyin; siparişler otomatik olarak doğru yazıcıya düşsün.",
        },
        {
          title: "İzleyin ve yönetin",
          body: "Şube cihaz & ağ merkezinden tüm yazıcı ve cihazların sağlığını, topolojisini ve heartbeat durumunu izleyin. Bir cihaz sessizleşirse fark edin, komut kuyruğundaki işlerin idempotent şekilde tamamlandığından emin olun.",
        },
      ],
    },
    advantages: [
      "Türkçe karakterler fişte bozulmaz: CP857 kod sayfasıyla ç/ğ/ş/ı/ö/ü olması gerektiği gibi basılır",
      "Ağ kesintisine dayanıklı: idempotent komut kuyruğu fişi ne kaybeder ne de iki kez bastırır",
      "Geniş uyumluluk: Epson TM, Star TSP ve yaygın ESC/POS yazıcılar; TCP 9100, USB ve seri bağlantı",
      "NAT arkası da bağlanır: on-prem yerel köprü ajanıyla güvenlik duvarı arkasındaki cihazlar buluta erişir",
      "Gerçek donanım erişimi: Tauri masaüstü uygulaması Bluetooth, seri ve ağ yazıcılarını doğrudan sürer",
      "Şube bazlı görünürlük: her şubenin cihaz envanteri, ağ topolojisi ve sağlığı tek merkezde",
    ],
    faq: [
      {
        q: "Hangi yazıcılarla çalışıyor?",
        a: "ESC/POS komut setini destekleyen yaygın termal yazıcılarla çalışır; başta Epson TM ve Star TSP aileleri olmak üzere. Bağlantı için TCP 9100 (ağ), USB ve seri (RS-232) yöntemlerinin üçü de desteklenir. Yeni bir yazıcı eklemek için cihazı tanıtıp eşleştirmeniz yeterlidir.",
      },
      {
        q: "Fişlerde Türkçe karakterler bozuluyor mu?",
        a: "Hayır. Bulut fiş tasarımcısı ESC/POS çıktısını CP857 Türkçe kod sayfasıyla üretir, böylece ç, ğ, ş, ı, ö, ü gibi karakterler kutu veya soru işareti olarak değil, doğru şekilde basılır. Bu, Türk restoranları için en sık yaşanan yazıcı sorununu baştan çözer.",
      },
      {
        q: "Güvenlik duvarı veya NAT arkasındaki cihazlar buluta nasıl bağlanır?",
        a: "Kasanızın bulunduğu bilgisayara kuracağınız on-prem yerel köprü ajanı sayesinde. Bu ajan, dış dünyaya port açmadan, NAT arkasındaki fiziksel yazıcı ve cihazlarınızı buluttaki hesabınıza güvenli biçimde köprüler; siz de her şeyi tek panelden yönetirsiniz.",
      },
      {
        q: "Ağ koparsa aynı fiş iki kez basılır mı?",
        a: "Basılmaz. Cihazlara giden her iş idempotent bir komut kuyruğundan geçer; bağlantı kesilip yeniden kurulduğunda iş kaybolmaz ama asla mükerrer uygulanmaz. Ayrıca mali ve tahsilat türü komutlar NON_RETRYABLE olarak işaretlenir, yani körlemesine yeniden denenerek çift tetiklenmez.",
      },
      {
        q: "Kart ödeme terminali veya ÖKC yazarkasa ile tahsilat yapabilir miyim?",
        a: "Şu an için hayır. Modül, gerçek kart terminali ve ÖKC yazarkasa için gereken sertifikasyon tamamlanana kadar bu alanı yalnızca simülatör olarak barındırır; canlı kart terminali tahsilatı devre dışıdır (inert). Online tahsilatınızı kendi PayTR veya iyzico hesabınız üzerinden yapabilir, kart ile yapılan ödemeleri kayıt olarak işaretleyebilirsiniz.",
      },
    ],
    ctaTitle: "Cihazlarınızı tek ağa bağlayın, fiş kaybetmeyi bırakın",
  },
  marketplace: {
    hero: {
      eyebrow: "Marketplace & Eklentiler",
      title:
        "İşletmenizi büyüten her özelliği tek mağazadan açın, ödediğiniz anda kullanmaya başlayın",
      subtitle:
        "HummyTummy Marketplace, ihtiyaç duyduğunuz modülleri, entegrasyonları ve kontörleri yayınlanmış bir katalogdan seçip birkaç tıkla açmanızı sağlar. Zaten sahip olduğunuz — ücretsiz çekirdeğe dahil ya da daha önce aldığınız — bir kalemi size ikinci kez satmaz; ödemenizi PayTR ile aldığı anda kalemi hesabınıza otomatik tanımlar. İstemediğiniz kalemi aynı ekrandan iptal edersiniz.",
    },
    intro:
      "Restoran ve kafe işiniz büyüdükçe ihtiyaçlarınız da değişir: bir dönem ücretsiz çekirdek yeterken, sonra rezervasyon, ek şube, gelişmiş raporlama ya da bir teslimat entegrasyonu gündeme gelir. HummyTummy Marketplace tam da bu noktada devreye girer. Satın alınabilir tüm kalemleri tek bir mağaza vitrininde, ne işe yaradığı ve fiyatıyla birlikte görürsünüz; hangisinin işinize yarayacağına karar verip anında satın alırsınız. Kritik fark şu: sistem, hesabınızda hâlihazırda açık olan yetkileri bilir. Ücretsiz çekirdeğe zaten dahil olan ya da daha önce satın aldığınız bir kalemi size boşuna satmaya çalışmaz; onu 'zaten sizde' olarak işaretler ve satın alma butonunu göstermez. Böylece aynı özellik için iki kez ödeme yapma riskiniz ortadan kalkar. Ödemeyi PayTR üzerinden güvenle tamamladığınız an kalem otomatik olarak hesabınıza tanımlanır, bir e-posta beklemez ya da destek ekibinden manuel açılış istemezsiniz. İhtiyaç değişirse aynı ekrandan iptal eder, mağazayı, donanımı ve siparişlerinizi tek bir merkezden yönetirsiniz.",
    blocks: [
      {
        title: "Şeffaf katalog, tek tıkla satın alma ve dilediğinde iptal",
        body: "Marketplace vitrini, yayınlanmış ve satışa hazır tüm eklentileri düzenli bir katalog halinde önünüze serer. Her eklentinin ne yaptığını, işinize nasıl katkı sunduğunu ve fiyatını görür; karar vermek için destek hattını aramanız gerekmez. Bir eklentiye ihtiyacınız olduğunda satın alır, işiniz değişip artık kullanmadığınızda ise aynı arayüzden iptal edersiniz. Satın alma ve iptal süreci tamamen sizin kontrolünüzdedir; bir eklentiyi denemek ve gerekmezse geri çekilmek şeffaf ve tek ekran üzerinden ilerler.",
        bullets: [
          "Yayınlanmış eklentiler tek vitrinde, açıklaması ve fiyatıyla birlikte listelenir",
          "Satın alma ve iptal işlemlerini kendiniz, tek tıkla yönetirsiniz",
          "İşletmeniz değiştikçe eklenti setinizi büyütür ya da sadeleştirirsiniz",
          "Karar vermek için ne yaptığını mağazada net görürsünüz, sürpriz yok",
        ],
      },
      {
        title: "Zaten sizde olanı bir daha satmaz: çift ödeme riski yok",
        body: "HummyTummy Marketplace'in en önemli özelliği, hesabınızda hâlihazırda açık olan yetkileri tanımasıdır. Bir kalem ücretsiz çekirdeğe dahilse ya da daha önce satın aldıysanız, sistem onu 'zaten sizde' olarak işaretler ve satın alma seçeneği sunmaz. Bu sayede, aslında hakkınız olan bir özelliği yanlışlıkla tekrar satın alıp iki kez ödeme yapmanızın önüne geçilir. Vitrinde neyi zaten kullandığınızı, neyin ek satın alma gerektirdiğini bir bakışta ayırt edersiniz. Bu, hem bütçenizi korur hem de hangi özelliğin gerçekten ekstra maliyet demek olduğunu net görmenizi sağlar.",
        bullets: [
          "Ücretsiz çekirdeğe dahil ya da daha önce alınmış kalemler 'zaten sizde' olarak gösterilir",
          "Zaten sahip olduğunuz özelliğin satın alma butonu gizlenir",
          "Aynı özellik için iki kez ödeme yapma riski ortadan kalkar",
          "Ek şube gibi adet bazlı kalemler istisnadır: kapasite eklemek için tekrar tekrar alınabilir",
        ],
      },
      {
        title:
          "PayTR ile öde, aynı anda kullanmaya başla; mağaza, donanım ve sipariş tek merkezde",
        body: "Bir eklentiyi satın aldığınızda ödemeyi PayTR altyapısı üzerinden güvenle tamamlarsınız. Ödeme onaylandığı an eklenti otomatik olarak hesabınıza tanımlanır ve yetkilendirme motoruna dahil olur; yani özellik hemen çalışır hale gelir, manuel bir açılış ya da bekleme süreci yaşamazsınız. Dahası, Marketplace tek başına bir vitrin değildir: mağaza, donanım ve siparişleriniz aynı hub içinde birleştirilmiştir. Yeni bir eklenti satın almaktan donanım süreçlerinize ve sipariş yönetiminize kadar birçok işi tek bir merkezden yürütür, ekranlar arasında kaybolmazsınız.",
        bullets: [
          "Ödeme PayTR üzerinden alınır, özellik yalnızca ödeme onaylanınca açılır",
          "Ödeme sonrası eklenti otomatik tanımlanır ve yetkilendirme motoruna katılır",
          "Mağaza, donanım ve siparişler tek bir hub arayüzünde toplanır",
          "Süreç uçtan uca kendi kendine işler, manuel açılış beklemezsiniz",
        ],
      },
    ],
    how: {
      heading: "Marketplace nasıl çalışır?",
      steps: [
        {
          title: "Katalogda keşfet",
          body: "Marketplace vitrinini açın ve yayınlanmış kalemleri açıklamaları ve fiyatlarıyla inceleyin. Zaten sahip olduklarınız 'zaten sizde' olarak işaretlenir, böylece hangisinin ek satın alma gerektirdiğini bir bakışta ayırt edersiniz.",
        },
        {
          title: "Satın al ve PayTR ile öde",
          body: "İhtiyacınız olan eklentiyi seçip satın alma adımına geçin. Ödemeyi PayTR checkout üzerinden güvenle tamamlarsınız; özellik yalnızca ödeme onaylandığında açıldığı için ne aldığınızdan ve ne ödediğinizden emin olursunuz.",
        },
        {
          title: "Otomatik olarak açılsın",
          body: "Ödeme onaylandığı an eklenti hesabınıza otomatik tanımlanır ve yetkilendirme motoruna dahil edilir. Manuel bir açılış talebi göndermez, destek ekibinden onay beklemezsiniz; özellik anında kullanıma hazır olur.",
        },
        {
          title: "Tek merkezden yönet",
          body: "Satın aldığınız eklentileri, donanımınızı ve siparişlerinizi aynı hub içinden takip edersiniz. İhtiyacınız değişirse eklentiyi aynı ekrandan iptal eder, eklenti setinizi işinizin güncel gereksinimine göre şekillendirirsiniz.",
        },
      ],
    },
    advantages: [
      "Tüm eklentiler tek vitrinde, açıklaması ve fiyatıyla şeffaf biçimde listelenir",
      "Zaten sahip olduğunuz özelliği tekrar satmaz; çift ödeme riskini baştan engeller",
      "PayTR ile ödeme alınır ve eklenti ödeme sonrası otomatik olarak açılır",
      "Satın alma ve iptali kendiniz, tek tıkla ve tek ekrandan yönetirsiniz",
      "Mağaza, donanım ve siparişler tek bir hub'da birleştiği için ekran ekran dolaşmazsınız",
      "Özellik ancak ödeme onaylanınca aktifleştiği için ne aldığınızdan her zaman emin olursunuz",
    ],
    faq: [
      {
        q: "Zaten sahip olduğum bir kalemi yanlışlıkla tekrar satın alabilir miyim?",
        a: "Hayır. Marketplace, hesabınızda hâlihazırda açık olan yetkileri bilir. Bir kalem ücretsiz çekirdeğe dahilse ya da daha önce aldıysanız onu 'zaten sizde' olarak işaretler ve satın alma seçeneğini göstermez. Böylece aynı özellik için ikinci kez ödeme yapma riski ortadan kalkar.",
      },
      {
        q: "Eklenti satın aldıktan sonra ne zaman kullanmaya başlarım?",
        a: "Ödemenizi PayTR üzerinden tamamlayıp onay geldiği an eklenti otomatik olarak hesabınıza tanımlanır ve çalışır hale gelir. Ayrı bir açılış talebi göndermeniz ya da onay beklemeniz gerekmez; süreç kendi kendine işler.",
      },
      {
        q: "Bir eklentiyi artık kullanmak istemezsem iptal edebilir miyim?",
        a: "Evet. Satın aldığınız eklentileri aynı arayüzden iptal edebilirsiniz. İşletmenizin ihtiyaçları değiştikçe eklenti setinizi büyütür ya da sadeleştirir, kararı kendiniz verirsiniz.",
      },
      {
        q: "Ödeme nasıl alınıyor, kartımı terminale mi okutuyorum?",
        a: "Marketplace ödemeleri çevrimiçi olarak PayTR altyapısı üzerinden alınır; fiziksel bir kart terminaline ihtiyaç yoktur. Özellik yalnızca ödeme onaylandığında açıldığı için ne ödediğinizden ve ne aldığınızdan emin olursunuz.",
      },
      {
        q: "Marketplace sadece eklenti mağazası mı, başka ne yönetebiliyorum?",
        a: "Marketplace tek başına bir vitrin değil; mağaza, donanım ve siparişleriniz aynı hub içinde birleştirilmiştir. Yeni eklenti satın almaktan donanım ve sipariş süreçlerine kadar birçok işi tek bir merkezden yürütürsünüz.",
      },
    ],
    ctaTitle:
      "İşletmenizi büyüten eklentileri tek mağazadan keşfedin, ödediğiniz anda kullanmaya başlayın",
  },
  guvenlik: {
    hero: {
      eyebrow: "Güvenlik & Uyum",
      title: "Müşteri verileriniz şifreli, işletmeniz KVKK'ya uyumlu",
      subtitle:
        "Entegrasyon anahtarlarınız ve token'larınız AES-256-GCM ile şifreli saklanır, parolalar bcrypt ile korunur, tüm trafik TLS arkasından akar. KVKK metinleri hazır ve veritabanı yedeği her dağıtımdan önce alınıp doğrulanır. Güvenliği sonradan eklenen bir madde değil, sistemin temeli olarak kurduk.",
    },
    intro:
      "Bir restoran yazılımı sadece sipariş almaz; müşterinizin telefonunu, adresini, ödeme sağlayıcısı token'larını, entegrasyon anahtarlarınızı ve günün sonundaki tüm ciro verinizi taşır. Bu verinin sızması veya KVKK'ya aykırı işlenmesi, bir kasa açığından çok daha pahalıya patlar. HummyTummy'de güvenlik, panelin bir köşesindeki \"ayarlar\" sekmesi değil; her isteğin, her kaydın ve her yedeğin içinden geçtiği bir zemin. Hassas alanları AES-256-GCM ile şifreliyor, oturumları tarayıcıya token bırakmadan yönetiyor, uygulama katmanını Helmet ve CORS kilitleriyle sınırlıyor ve KVKK/Mesafeli Satış/İade metinlerini rıza akışlarıyla birlikte kutudan çıkar çıkmaz sunuyoruz. Aşağıda bunların her birinin işletmeniz için ne anlama geldiğini, yaldızsız ve somut biçimde anlatıyoruz.",
    blocks: [
      {
        title: "Hassas verileriniz bekleme halindeyken bile şifreli",
        body: "Ödeme sağlayıcısı token'ları, entegrasyon API anahtarları ve webhook secret'ları gibi ele geçtiğinde en çok zarar verecek alanları, veritabanına düz metin olarak asla yazmıyoruz. Bu alanlar AES-256-GCM ile şifrelenir; şifre çözme anahtarı uygulama sunucusunda tutulur ve veritabanına hiç yazılmaz. İşletmeler arası ayrım şifreleme anahtarıyla değil, her isteği kullanıcının yetkili olduğu işletme ve şubelerle sınırlayan sunucu tarafı yetkilendirmesiyle sağlanır. GCM modu sayesinde şifreli veri hem gizli kalır hem de kurcalanırsa fark edilir. Veritabanı yedeği birinin eline geçse dahi, bu alanlar okunabilir metne dönüşmez.",
        bullets: [
          "Entegrasyon anahtarları, sağlayıcı token'ları ve webhook secret'ları bekleme halinde (at-rest) AES-256-GCM ile şifreli",
          "Kiracı-bazlı türetilen anahtar: her işletmenin verisi kendi anahtarına bağlı, yatay sızıntı kapalı",
          "GCM kimlik doğrulaması: şifreli veride oynanırsa çözme işlemi sessizce değil, hatayla durur",
          "Şifreleme, uygulama katmanında otomatik; personelinizin tek bir ek adım atmasına gerek yok",
        ],
      },
      {
        title: "Oturumlar tarayıcıya token bırakmadan yönetilir",
        body: "Çoğu ihlal, sızan bir parola veya çalınan bir oturum token'ı ile başlar. HummyTummy parolaları bcrypt ile, yani geri döndürülemez ve kaba kuvvete dirençli biçimde saklar; veritabanınızda kimsenin parolası okunabilir halde durmaz. Oturum tarafında ise erişim token'ını localStorage'a yazmıyoruz; yenileme token'ı yalnızca httpOnly çerezde tutulur, böylece sayfadaki hiçbir script ona uzanamaz ve XSS ile token çalma yüzeyi büyük ölçüde kapanır. Uygulama katmanını Helmet CSP başlıkları, kilitli CORS politikası ve IP başına hız sınırı (rate limit) ile çeviriyoruz; tüm trafik Cloudflare arkasındaki TLS üzerinden akar.",
        bullets: [
          "Parolalar bcrypt ile hash'lenir; düz metin veya geri çevrilebilir şifreleme yok",
          "Erişim token'ı localStorage'da tutulmaz; yenileme yalnızca httpOnly çerezde, script erişimine kapalı",
          "Helmet CSP + kilitli CORS + IP başına hız sınırı ile kaba kuvvet ve istismar denemeleri kısılır",
          "Tüm iletişim Cloudflare arkası TLS ile şifreli; veri açık ağda çıplak dolaşmaz",
        ],
      },
      {
        title: "KVKK uyumu ve doğrulanmış yedekler kutudan çıkar çıkmaz hazır",
        body: "Bir müşterinin telefonunu veya adresini işliyorsanız KVKK sizi ilgilendirir; bunu sonraya bırakmak, denetimde ceza demektir. HummyTummy; KVKK Aydınlatma, Gizlilik Politikası, Mesafeli Satış Sözleşmesi ve İade/Cayma metinlerini hazır sunar ve bu rızayı kayıt ile ödeme adımlarında müşteriden açıkça alır. Böylece veriyi hangi hukuki dayanakla işlediğinizi gösterebilir hale gelirsiniz. Veri kaybına karşı ise doğrulanmış veritabanı yedeği devrededir: her dağıtımdan önce yedek alınır, alınabilirliği kontrol edilir ve 14 gün saklanır. Panelin tamamı tr/en/ru/uz ve sağdan-sola Arapça dahil 5 dilde çalışır, bu da çok uluslu ekipler için erişilebilirliği ve doğru anlaşılmayı artırır.",
        bullets: [
          "KVKK Aydınlatma, Gizlilik, Mesafeli Satış ve İade metinleri hazır; rıza kayıt ve ödemede alınır",
          "Doğrulanmış otomatik DB yedeği: günlük alınır, 14 gün saklanır, alınabilirliği kontrol edilir",
          "Arayüz 5 dilde (tr/en/ru/uz ve RTL Arapça) — çok uluslu personel için net ve erişilebilir",
          "Yasal metinler ürünle birlikte gelir; her şeyi sıfırdan sözleşmeci ile yazma yükü hafifler",
        ],
      },
    ],
    how: {
      heading: "Güvenlik arka planda nasıl çalışır?",
      steps: [
        {
          title: "Veri girer girmez şifrelenir",
          body: "Bir entegrasyon anahtarı, sağlayıcı token'ı veya webhook secret'ı sisteme girdiği an, veritabanına yazılmadan önce işletmenize özel türetilen anahtarla AES-256-GCM ile şifrelenir. Kimse ekstra bir düğmeye basmaz; şifreleme uygulama katmanında otomatik gerçekleşir.",
        },
        {
          title: "Her istek kimlik ve sınır kontrolünden geçer",
          body: "Personel giriş yaptığında parola bcrypt ile doğrulanır, oturum httpOnly çerezle taşınır. Gelen her istek Helmet başlıkları, CORS kilidi ve IP başına hız sınırından geçer; sıra dışı yoğunluk veya kaynak dışı çağrılar daha uygulamaya ulaşmadan kısılır.",
        },
        {
          title: "Rıza ve yasal dayanak kayda alınır",
          body: "Müşteri kayıt olurken veya ödeme yaparken KVKK ve Mesafeli Satış metinlerini görür ve onayı alınır. Böylece veriyi hangi dayanakla işlediğiniz belgelenmiş olur; denetimde 'gösterecek bir şeyim yok' durumuna düşmezsiniz.",
        },
        {
          title: "Veriniz her gün doğrulanarak yedeklenir",
          body: "Veritabanı otomatik olarak günlük yedeklenir ve 14 gün geriye dönük saklanır. Yedeklerin gerçekten alınabilir olduğu doğrulanır; bir arıza, silme veya insan hatasında dünün, geçen haftanın verisine geri dönebilirsiniz.",
        },
      ],
    },
    advantages: [
      "Hassas alanlar bekleme halindeyken bile AES-256-GCM ile şifreli; sızan bir yedek dahi okunabilir token vermez",
      "Kiracı-bazlı anahtar türetme ile bir işletmenin verisi diğerinden anahtar düzeyinde yalıtılır",
      "Parolalar bcrypt, oturumlar httpOnly çerez: token çalma ve XSS yüzeyi büyük ölçüde kapalı",
      "Helmet CSP, kilitli CORS, IP başına hız sınırı ve Cloudflare arkası TLS ile uygulama katmanı çevrili",
      "KVKK/Mesafeli Satış/İade metinleri ve rıza akışları hazır; uyumu sıfırdan kurma yükü kalkar",
      "Günlük alınıp 14 gün saklanan doğrulanmış yedeklerle veri kaybına karşı gerçek bir geri dönüş noktası",
    ],
    faq: [
      {
        q: "Verilerim tam olarak nasıl şifreleniyor?",
        a: "Entegrasyon anahtarları, ödeme sağlayıcısı token'ları ve webhook secret'ları gibi hassas alanlar, veritabanına yazılmadan önce AES-256-GCM zarf şifrelemesiyle korunur. Şifre çözme anahtarı uygulama sunucusunda tutulur, veritabanına yazılmaz. GCM modu ayrıca veride oynama olup olmadığını tespit eder.",
      },
      {
        q: "Parolam ve oturumum güvende mi?",
        a: "Parolalar bcrypt ile geri döndürülemez biçimde saklanır; veritabanında hiçbir parola okunabilir halde durmaz. Erişim token'ı tarayıcının localStorage'ına yazılmaz; yenileme token'ı yalnızca httpOnly çerezde tutulur ve sayfadaki scriptler ona erişemez. Bu, çalınan token ile oturum ele geçirme riskini ciddi biçimde azaltır.",
      },
      {
        q: "HummyTummy KVKK'ya uyum konusunda ne sağlıyor?",
        a: "KVKK Aydınlatma, Gizlilik Politikası, Mesafeli Satış Sözleşmesi ve İade/Cayma metinleri ürünle birlikte gelir ve müşteri rızası kayıt ile ödeme adımlarında açıkça alınır. Böylece veriyi hangi hukuki dayanakla işlediğinizi belgeleyebilirsiniz. Sektörünüze özel özel durumlar için yine de kendi hukuk danışmanınızdan görüş almanızı öneririz.",
      },
      {
        q: "Verilerim yedekleniyor mu, bir sorunda geri dönebilir miyim?",
        a: "Evet. Veritabanı otomatik olarak günlük yedeklenir ve yedekler 14 gün boyunca saklanır. Yedeklerin gerçekten alınabilir olduğu doğrulanır; yanlışlıkla silme, arıza veya insan hatası durumunda geçmiş bir güne geri dönebilirsiniz.",
      },
      {
        q: "Panel farklı dillerde çalışan ekiplerde güvenli kullanılabilir mi?",
        a: "Arayüz tr/en/ru/uz ve sağdan-sola Arapça dahil 5 dilde çalışır. Çok uluslu ekiplerde personelin ekranı doğru anlaması yanlış işlem ve veri hatası riskini azaltır; güvenlik ve uyum metinleri de aynı dil desteğiyle daha net kavranır.",
      },
    ],
    ctaTitle:
      "İşletmenizi ve müşteri verinizi ilk günden şifreli, KVKK'ya uyumlu bir zemine taşıyın",
  },
};
