/**
 * Text of the Turkish guides (see ./guide-index.ts).
 *
 * How they are written: every heading is a question somebody types, and the
 * first sentence under it is the whole answer. Search and answer engines lift
 * single passages, so each one has to stand without the one before it.
 *
 * Rules on this page follow the sources listed with each guide, read on the
 * guide's `updated` day. Do not change a rule without reading its source
 * again. What HummyTummy does and does not do is stated as it is today: the
 * delivery platforms and cash registers are not connected yet, and the pages
 * say so.
 */
import type { Source } from './karekod';

export interface GuideTable {
  head: string[];
  rows: string[][];
}

export interface GuideSection {
  heading: string;
  body?: string[];
  list?: string[];
  table?: GuideTable;
  /** Draws the food cost calculator under the text. */
  calculator?: boolean;
}

export interface Guide {
  metaTitle: string;
  metaDescription: string;
  /** The answer in full, shown first. */
  answer: string;
  /** Set on pages about regulation. */
  legal?: boolean;
  sections: GuideSection[];
  faq: { q: string; a: string }[];
  sources: Source[];
  /** Locale-less paths of pages that continue the subject. */
  related: { label: string; href: string }[];
  cta: { title: string; text: string };
}

const LABELLING_GUIDE: Source = {
  label: 'Türk Gıda Kodeksi Gıda Etiketleme ve Tüketicileri Bilgilendirme Yönetmeliği Kılavuzu (20.1–20.3, 41 ve 47. maddeler)',
  url: 'https://kms.kaysis.gov.tr/Home/Goster/204259',
  publisher: 'Tarım ve Orman Bakanlığı',
};
const PRICE_TAG_CHANGE: Source = {
  label: 'Fiyat Etiketi Yönetmeliğinde Değişiklik Yapılmasına Dair Yönetmelik',
  url: 'https://www.resmigazete.gov.tr/eskiler/2026/01/20260130-2.htm',
  publisher: 'resmigazete.gov.tr (RG 30/1/2026, 33153)',
};
const PRICE_TAG_FAQ: Source = {
  label: 'Fiyat etiketleri hakkında bilgilendirme (22 Haziran 2026)',
  url: 'https://tuketici.ticaret.gov.tr/yayinlar/tuketici-bilgi-rehberi/fiyat-etiketleri-hakkinda-bilgilendirme',
  publisher: 'Ticaret Bakanlığı',
};

export const GUIDE_CONTENT: Record<string, Guide> = {
  'adisyon-programi': {
    metaTitle: 'Adisyon Programı Nedir, Nasıl Seçilir? (2026)',
    metaDescription:
      'Adisyon programı ne işe yarar, yazarkasadan farkı nedir, kafe ve restoran için kaça mal olur, denerken neye bakılır? Fiyat tablosu ve 10 maddelik deneme listesiyle.',
    answer:
      'Adisyon programı, restoran ve kafelerde masanın hesabını kağıt yerine ekranda tutan yazılımdır. Garson siparişi telefondan ya da tabletten girer, sipariş mutfağa düşer, tutar masanın hesabına yazılır, kasada bölünerek ya da tek seferde kapatılır. Seçerken önce şu üçüne bakın: internet kesilince satış durmuyor mu, fiyata KDV ve bütün kullanıcılar dahil mi, kendi menünüzle ücretsiz deneyebiliyor musunuz.',
    sections: [
      {
        heading: 'Adisyon programı ne işe yarar?',
        body: ['Bir servis boyunca elle yapılan işlerin yerini alır:'],
        list: [
          '**Sipariş:** Garson masada girer, mutfağa gidip gelmez. Ürün seçenekleri ve notlar okunaklı gider.',
          '**Mutfak:** Sipariş mutfak ekranında ya da mutfak yazıcısında çıkar, bekleme süresi görünür.',
          '**Hesap:** Masa taşınır, birleştirilir, hesap kişiye ya da ürüne göre bölünür.',
          '**Kasa:** Nakit, kart ve yemek kartı ayrı izlenir, gün sonunda sayım yapılır.',
          '**Rapor:** Hangi ürün, hangi saatte, ne kadar sattı sorusu tahminle değil kayıtla cevaplanır.',
          '**Denetim:** İndirim, ikram ve silinen ürün kimin yaptığıyla birlikte kayıtta kalır.',
        ],
      },
      {
        heading: 'Adisyon programı yazarkasanın yerine geçer mi?',
        body: [
          'Hayır. Adisyon işletmenin sipariş ve hesap kaydıdır, yazarkasa fişi ya da e-Arşiv fatura ise mali belgedir. Adisyon programı kullansanız da satışın mali belgesini kesmeye devam edersiniz.',
          'Bazı programlar yazarkasaya doğrudan bağlanıp tutarı kendisi gönderir, bazılarında tutar cihaza elle girilir. HummyTummy’de yazarkasa bağlantısı henüz açık değildir. e-Fatura ve e-Arşiv ise kendi entegratör hesabınızla (Nilvera, NES, Paraşüt, Foriba, Logo) kesilir.',
        ],
      },
      {
        heading: 'Kafe için adisyon programı restorandan farklı mı?',
        body: [
          'Aynı program ikisinde de çalışır, ağırlık değişir. Kafede hız, tezgahta hızlı satış, ürün seçenekleri (süt, şurup, boy) ve sadakat kartı öne çıkar. Restoranda masa planı, sipariş sırası (başlangıç, ana yemek), hesap bölme ve mutfak ekranı öne çıkar. Denerken kendi en yoğun saatinizin akışını kurun.',
        ],
      },
      {
        heading: 'Adisyon programı fiyatları ne kadar?',
        body: [
          'HummyTummy’de paketler yıllık 4.200 TL’den, aylık ödemede 420 TL’den başlar. Fiyatlara KDV dahildir; kullanıcı, masa, ürün ve sipariş sayısı sınırlı değildir.',
          'Üreticiler fiyatı farklı yazar: kimi KDV hariç, kimi personel sayısına göre, kimi teklifle. Karşılaştırırken aynı esasa çevirin. Rakip fiyatlarını üreticilerin kendi sayfalarından okuyup tarihiyle [ayrı bir sayfada](/restoran-yazilimi-fiyatlari) topladık.',
        ],
        table: {
          head: ['HummyTummy paketi', 'Yıllık', 'Aylık ödemede', 'Öne çıkan'],
          rows: [
            ['Başlangıç', '4.200 TL', '420 TL', 'Adisyon ve kasa, mutfak ekranı, QR menü, masa planı'],
            ['Standart', '5.900 TL', '590 TL', 'Ayrıca gelişmiş raporlar, rezervasyon, personel, e-Fatura bağlantısı'],
            ['Pro', '9.900 TL', '990 TL', 'Ayrıca stok ve reçete maliyeti, yapay zekâ menü stüdyosu, API'],
          ],
        },
      },
      {
        heading: 'Denerken neye bakmalıyım?',
        body: ['Demo izlemek yetmez. Kendi menünüzü girip şu on işi yapın:'],
        list: [
          'Bir masaya sipariş girin, üstüne ikinci siparişi ekleyin.',
          'Üründe seçenek ve not kullanın, mutfakta nasıl göründüğüne bakın.',
          'Masayı taşıyın, iki masayı birleştirin.',
          'Hesabı önce kişi sayısına, sonra ürüne göre bölün.',
          'Bir ürünü silin ve bir ikram yapın; kaydın nerede göründüğünü bulun.',
          'İnterneti kapatın, sipariş girip ödeme alın, interneti açın.',
          'Gün sonunu alın, nakit sayımını girin.',
          'Garson hesabıyla girin, indirim yapıp yapamadığına bakın.',
          'Verinizi dışa aktarın. Ayrılmak isterseniz elinizde ne kalacağını şimdi görün.',
          'Destek hattını arayın ve kaç dakikada cevap aldığınıza bakın.',
        ],
      },
      {
        heading: 'HummyTummy kimler için uygun değil?',
        body: [
          'Bugün yazarkasaya otomatik bağlantı ya da Yemeksepeti, Getir, Trendyol Yemek ve Migros Yemek siparişlerinin kendiliğinden düşmesi şartınızsa, HummyTummy şu an uygun değildir. Bu platformlar için onay süreci sürüyor ve ön kayıt alıyoruz.',
          'Masa servisi, tezgah satışı ya da kendi kuryesiyle paket servis yapan, bilgisayar kurulumu istemeyen tek ya da birkaç şubeli işletmeler için uygundur.',
        ],
      },
    ],
    faq: [
      {
        q: 'Adisyon programı kullanmak zorunlu mu?',
        a: 'Hayır. Adisyon programı bir yönetim aracıdır, kullanma zorunluluğu yoktur. e-Adisyon uygulaması da bu sayfanın yazıldığı tarihte hiçbir mükellef grubu için zorunlu değildir.',
      },
      {
        q: 'Ücretsiz adisyon programı var mı?',
        a: 'Ücretsiz olduğunu söyleyen programlar vardır; kullanıcı, ürün ya da sipariş sınırına ve verinizi dışa aktarıp aktaramadığınıza bakın. HummyTummy’de ücretsiz paket yoktur, bütün özelliklerin açık olduğu 14 günlük ücretsiz deneme vardır ve kredi kartı istenmez.',
      },
      {
        q: 'Adisyon programı telefondan kullanılır mı?',
        a: 'Evet. HummyTummy tarayıcıda çalışır; garson telefondan ya da tabletten sipariş girer, kasa bilgisayardan ya da tabletten kullanılır. Ayrı bir sunucu ya da özel cihaz gerekmez.',
      },
      {
        q: 'İnternet kesilirse adisyon programı çalışır mı?',
        a: 'Programa göre değişir. HummyTummy’de menü ve masalar cihazda saklanır; sipariş, nakit ve elle girilen kart ödemesi internetsiz alınır, bağlantı gelince alındığı saatle gönderilir. Bu sırada mutfak ekranı güncellenmez, mutfağa yazıcı fişiyle çalışılır.',
      },
      {
        q: 'Kurulum ne kadar sürer?',
        a: 'Program kurulumu gerekmez, hesap açınca hazırdır. Süreyi menünün uzunluğu belirler: ürünleri elle girersiniz ya da basılı menünün fotoğrafından aktarırsınız. Fotoğraftan aktarma Pro pakettedir, ilk aktarım ücretsizdir ve denemede açıktır.',
      },
    ],
    sources: [],
    related: [
      { label: 'Restoran yazılımı fiyatları, kaynaklarıyla', href: '/restoran-yazilimi-fiyatlari' },
      { label: 'e-Adisyon zorunlu mu?', href: '/e-adisyon-zorunlu-mu' },
      { label: 'POS ve ödeme özellikleri', href: '/ozellikler/pos-odeme' },
      { label: 'Kafeler için HummyTummy', href: '/cozumler/kafe' },
      { label: 'Restoranlar için HummyTummy', href: '/cozumler/restoran' },
    ],
    cta: {
      title: 'Bu listeyi kendi menünüzle deneyin',
      text: '14 gün bütün özellikler açık. Kredi kartı istemiyoruz, deneme bitince verileriniz silinmez.',
    },
  },

  'menude-alerjen-icindekiler-zorunlu-mu': {
    metaTitle: 'Menüde Alerjen, İçindekiler ve Kalori Zorunlu mu? (2026–2027)',
    metaDescription:
      'Restoran ve kafelerde alerjen bildirimi zorunlu. İçindekiler için son gün 31 Aralık 2026, kalori için tekil işletmelerde 31 Aralık 2027. Bakanlık kılavuzuna göre tarihler, 14 alerjen ve karekod kuralı.',
    answer:
      'Evet. Lokanta, kafe ve benzeri yerlerde alerjen, alkol ve domuz kaynaklı bileşen bilgisi vermek zorunludur. Yemeklerin içindekilerini bildirmek için son gün 31 Aralık 2026’dır. Enerji değeri (kalori) için son gün, tek işletmede ve aynı ilde ikiye kadar şubesi olanlarda 31 Aralık 2027, aynı ilde üç ve daha fazla şubesi olanlarda 31 Aralık 2026’dır. Ulusal zincirler için süre 1 Temmuz 2026’da doldu. Bilgi menüde, yazı tahtasında, broşürde, dijital ekranda ya da karekodla verilebilir.',
    legal: true,
    sections: [
      {
        heading: 'Hangi işletme hangi tarihe kadar uymalı?',
        body: ['Tarihler Tarım ve Orman Bakanlığı kılavuzunun 47. maddesindedir:'],
        table: {
          head: ['İşletme', 'İçindekiler', 'Kalori (enerji)'],
          rows: [
            ['Ulusal çapta zincir', '1 Temmuz 2026', '1 Temmuz 2026'],
            ['Yalnız bulunduğu ilde, üç ve üzeri şube', '31 Aralık 2026', '31 Aralık 2026'],
            ['Diğer bütün lokanta, kafe ve benzerleri', '31 Aralık 2026', '31 Aralık 2027'],
          ],
        },
      },
      {
        heading: 'Menüde hangi bilgiler olmalı?',
        list: [
          '**Alerjenler, alkol ve domuz kaynaklı bileşen:** Yemeğin adıyla birlikte, varsa yazılır. İçindekiler listesinde punto, yazı stili ya da arka plan rengiyle ayırt edilmelidir (41.2 ve 41.5).',
          '**İçindekiler:** Yemeğin içindeki bileşenler (41.3).',
          '**Enerji değeri:** Bir porsiyonun toplam kalorisi. Her malzemenin kalorisini ayrı ayrı yazmanız gerekmez.',
        ],
      },
      {
        heading: 'Karekod menü bu zorunluluğu karşılar mı?',
        body: [
          'Evet, içindekiler ve kalori karekodla verilebilir; ama tek başına kod yetmez. Kılavuzun 41.4. maddesi, müşterinin kolayca göreceği bir yerde iki şeyin yazılı olmasını ister: bu bilgiye karekodla ulaşılabileceği ve karekod okutacak cihazı olmayanlara istenirse bilginin sunulacağı.',
          'Örnek not: “İçindekiler, alerjen ve kalori bilgisine karekodu okutarak ulaşabilirsiniz. Cihazınız yoksa personelimizden isteyebilirsiniz.”',
          'Alerjen bildirimi için kılavuzun 20.2. maddesi karekodu afiş ya da yazı tahtası gibi yöntemlere ek olarak anar. 41.5. madde ise karekodu araçlar arasında sayar. İhtiyatlı yol, karekodun yanında görünür bir alerjen afişi de bulundurmaktır.',
        ],
      },
      {
        heading: 'Bildirilmesi zorunlu 14 alerjen hangileri?',
        list: [
          'Gluten içeren tahıllar',
          'Kabuklular (karides, yengeç gibi)',
          'Yumurta',
          'Süt',
          'Balık',
          'Hardal',
          'Yer fıstığı',
          'Soya fasulyesi',
          'Kereviz',
          'Acı bakla',
          'Sert kabuklu meyveler (fındık, ceviz, badem gibi)',
          'Kükürt dioksit ve sülfitler',
          'Yumuşakçalar (midye, kalamar gibi)',
          'Susam tohumu',
        ],
      },
      {
        heading: 'Bir porsiyonun kalorisi nasıl hesaplanır?',
        body: [
          'Her malzemenin porsiyondaki gramı, 100 gramdaki kalorisiyle çarpılıp 100’e bölünür, sonuçlar toplanır. Kılavuz, ortalama değerler için Bakanlığın TÜRKOMP veri tabanını gösterir.',
          'Kılavuzdaki örnekte 120 g dana eti, 100 g kuru soğan, 100 g domates, 20 g sivri biber ve 10 g tereyağıyla yapılan bir porsiyon et yemeği baharatlarla birlikte 312 kcal eder.',
        ],
      },
      {
        heading: 'Paket serviste de geçerli mi?',
        body: [
          'Evet. Kılavuzun 43.5. maddesine göre mesafeli satışta, yani internetten ya da telefonla satılan yemekte, içindekiler ve enerji bilgisi satın alma aşamasında verilmelidir. Yalnız paketin üzerine yazmak geç kalır; bilgi sipariş ekranında görünmelidir.',
        ],
      },
      {
        heading: 'HummyTummy’de bu bilgiler nereye girilir?',
        body: [
          'Menü ekranında ürünü açıp “Alerjen, alkol ve kalori” bölümünü ve içindekiler alanını doldurursunuz. Müşteri karekodu okutunca ürünün altında görür. Girilmemiş ürün için menü “alerjen yok” demez, personele sorulmasını ister. Karekodun kart ve yazdırma çıktısında gereken not hazır gelir. Bilgiyi siz girersiniz, doğruluğu işletmenin sorumluluğundadır. Bu alanlar her pakette vardır.',
        ],
      },
    ],
    faq: [
      {
        q: 'Küçük bir kafeyim, bana da zorunlu mu?',
        a: 'Evet. Kılavuz büyüklüğe göre muafiyet tanımaz, yalnız tarihi değiştirir. Zincir olmayan işletmeler içindekiler için 31 Aralık 2026’ya, kalori için 31 Aralık 2027’ye kadar uyum sağlar. Alerjen bildirimi zaten zorunludur.',
      },
      {
        q: 'Her malzemenin gramını yazmam gerekir mi?',
        a: 'Kılavuzun toplu tüketim yerleriyle ilgili maddeleri gram istemez; bileşenlerin ve porsiyonun toplam enerji değerinin bildirilmesini ister. Kaloriyi hesaplamak için gramları siz bilmelisiniz.',
      },
      {
        q: 'Alerjen tablosu asmak yeterli mi?',
        a: 'Afiş kullanılabilir ve müşterinin göreceği yerde durmalıdır. Ama hangi yemekte hangi alerjenin olduğu, yemeğin adıyla birlikte ayrıca belirtilmelidir.',
      },
      {
        q: '“Eser miktarda içerebilir” yazabilir miyim?',
        a: 'Yalnız kapsamlı bir risk değerlendirmesi bulaşmanın kaçınılmaz olduğunu gösteriyorsa yazılabilir (21.1). Her ürüne tedbir olsun diye yazmak kılavuza uygun değildir.',
      },
    ],
    sources: [
      LABELLING_GUIDE,
      {
        label: 'Toplu tüketim yerlerinde alerjen, bileşen ve enerji bildirimi zorunluluğu ve uyum süreleri (13 Temmuz 2026)',
        url: 'https://www.atonet.org.tr/duyuru/toplu-tuketim-yerlerinde-alerjen-bilesen-ve-enerji-bildirimi-zorunlulugu-ve-uyum-sureleri/',
        publisher: 'Ankara Ticaret Odası',
      },
      {
        label: 'Toplu tüketim yerlerinde bilgilendirme duyurusu (30 Haziran 2026)',
        url: 'https://guvenilirgida.tarimorman.gov.tr/Haber/Detay/18459',
        publisher: 'Tarım ve Orman Bakanlığı',
      },
    ],
    related: [
      { label: 'QR menü özellikleri', href: '/qr-menu' },
      { label: 'Karekod rehberi', href: '/karekod-rehberi' },
      { label: 'Kuver ve servis ücreti yasak mı?', href: '/kuver-servis-ucreti-yasak-mi' },
    ],
    cta: {
      title: 'İçindekileri ve alerjenleri karekod menünüze ekleyin',
      text: 'Ürünlerinizi girin, bilgi alanlarını doldurun, karekodu masaya koyun. 14 gün ücretsiz, kredi kartı istenmez.',
    },
  },

  'kuver-servis-ucreti-yasak-mi': {
    metaTitle: 'Kuver ve Servis Ücreti Yasak mı? (2026 Yönetmeliği)',
    metaDescription:
      '30 Ocak 2026’dan beri lokanta, kafe, restoran ve pastanelerde servis ücreti, masa ücreti, kuver ya da başka adla ilave ödeme istenemez. Yönetmelik metni, bahşiş ve menü için ne değişti.',
    answer:
      'Evet, yasak. Fiyat Etiketi Yönetmeliğinde 30 Ocak 2026’da yayımlanan ve aynı gün yürürlüğe giren değişiklikle lokanta, kafe, restoran, pastane ve benzeri yerlerde tüketiciden servis ücreti, masa ücreti, kuver ücreti ya da başka bir ad altında ilave ödeme istenemez. Müşterinin ödeyeceği tutar, menüde yazan ürün fiyatlarının toplamıdır. Bahşiş ise gönüllüdür, zorunlu tutulamaz.',
    legal: true,
    sections: [
      {
        heading: 'Yönetmelik tam olarak ne diyor?',
        body: [
          'Kural, Fiyat Etiketi Yönetmeliğinin 8. maddesindedir. Değişiklik 30 Ocak 2026 tarihli ve 33153 sayılı Resmî Gazete’de yayımlandı. Metin, yiyecek ve içecek hizmeti sunan işyerlerinde tüketiciden “servis ücreti, masa ücreti, kuver ücreti ve benzeri herhangi bir isim altında ilave ödeme” talep edilemeyeceğini söyler ve İş Kanununun 51. maddesini saklı tutar.',
          'İş Kanununun 51. maddesi, işyerinde yüzde olarak toplanan paraların işçilere ödenmesini düzenler. Bu istisnanın sizi ilgilendirdiğini düşünüyorsanız uygulamadan önce hukukçunuza ya da mali müşavirinize danışın.',
        ],
      },
      {
        heading: 'Menüye “servis ücreti eklenir” yazarsam olur mu?',
        body: [
          'Hayır. Önceden duyurmak ya da menüye yazmak yasağı kaldırmaz; ilave ödeme hiçbir ad altında istenemez. Menüdeki ve adisyon altındaki bu tür ibareleri kaldırın.',
        ],
      },
      {
        heading: 'Bahşiş alınabilir mi?',
        body: [
          'Evet, müşteri isterse. Ticaret Bakanlığı bahşişin tamamen tüketicinin isteğine bağlı, gönüllü bir ödeme olduğunu ve işletmece zorunlu tutulamayacağını belirtir. Hesaba kendiliğinden eklenen bahşiş gönüllü sayılmaz.',
        ],
      },
      {
        heading: 'Servis maliyetini nasıl karşılarım?',
        body: [
          'Maliyeti ürün fiyatının içine koyarsınız. Personel, ekmek, su ya da masa düzeni için ayrı kalem yerine, menü fiyatlarınızı bu giderleri taşıyacak şekilde belirlersiniz. [Maliyet hesaplama sayfasındaki](/restoran-maliyet-hesaplama) hesaplayıcı, porsiyon maliyetinden KDV dahil satış fiyatını çıkarır.',
        ],
      },
      {
        heading: 'Fiyat listesi için başka hangi kurallar var?',
        list: [
          'Fiyat listesi girişte ve masada bulunur; birden çok giriş kapısı varsa her birine ayrı ayrı konur.',
          'Masadaki liste karekodla gösterilebilir. Müşteri isterse basılı menü verilmesi zorunludur.',
          'Satılan bütün ürünler listede yer alır. Eksik her ürün ayrı aykırılık sayılır.',
          'Fiyatlar tüm vergiler dahil yazılır ve Türk Lirası, TL ya da ₺ ile gösterilir.',
        ],
      },
      {
        heading: 'Adisyon programımda kuver ayarı varsa ne yapmalıyım?',
        body: [
          'Kapatın. Programlarda bulunan kuver ve servis yüzdesi ayarları bu değişiklikten önceki uygulamadan kalmadır. HummyTummy’de bu ayar kapalı gelir ve ayar ekranında yönetmelik uyarısı vardır. Başka bir programda ayarı kapattıktan sonra deneme adisyonu basıp toplamı kontrol edin.',
        ],
      },
    ],
    faq: [
      {
        q: 'Canlı müzik ya da masa ücreti alınabilir mi?',
        a: 'Yönetmelik “masa ücreti” ve “benzeri herhangi bir isim altında ilave ödeme” ifadesini kullanır; lokanta, kafe ve benzeri yerlerde bu adla ilave ödeme istenemez. Biletli etkinlik gibi ayrı satılan bir hizmetiniz varsa hukukçunuza danışın.',
      },
      {
        q: 'Ekmek ve su için ücret istenebilir mi?',
        a: 'Menüde fiyatıyla yer alan ve müşterinin sipariş ettiği ürün satılabilir. İstenmeden masaya konup hesaba eklenen bir kalem ise ilave ödeme sayılma riski taşır.',
      },
      {
        q: 'Paket siparişte teslimat ücreti de yasak mı?',
        a: 'Yasağın metni servis, masa ve kuver ücretini ve benzerlerini sayar; teslimat ücretini adıyla anmaz. Teslimat ücreti alıyorsanız siparişten önce açıkça gösterin ve kendi durumunuz için danışın.',
      },
      {
        q: 'Karekod menü tek başına yeterli mi?',
        a: 'Hayır. Ticaret Bakanlığına göre karekod fiyat listesini göstermek için kullanılabilir ama müşteri isterse basılı menü verilmesi zorunludur; yalnız karekod dayatılamaz.',
      },
    ],
    sources: [
      PRICE_TAG_CHANGE,
      PRICE_TAG_FAQ,
      {
        label: 'Fiyat Etiketi Yönetmeliğinde değişiklik yapıldı',
        url: 'https://ticaret.gov.tr/haberler/ticaret-bakanligi-tarafindan-fiyat-etiketi-yonetmeliginde-degisiklik-yapildi',
        publisher: 'Ticaret Bakanlığı',
      },
      {
        label: 'Fiyat Etiketi Yönetmeliği, güncel metin',
        url: 'https://www.mevzuat.gov.tr/mevzuat?MevzuatNo=19819&MevzuatTur=7&MevzuatTertip=5',
        publisher: 'mevzuat.gov.tr',
      },
    ],
    related: [
      { label: 'Yemek maliyeti nasıl hesaplanır?', href: '/restoran-maliyet-hesaplama' },
      { label: 'Menüde alerjen ve içindekiler zorunlu mu?', href: '/menude-alerjen-icindekiler-zorunlu-mu' },
      { label: 'Karekod rehberi', href: '/karekod-rehberi' },
    ],
    cta: {
      title: 'Fiyat değişince menü de değişsin',
      text: 'Fiyatı bir kez girin; kasada, karekod menüde ve adisyonda aynı anda güncellensin. 14 gün ücretsiz, kredi kartı istenmez.',
    },
  },

  'paket-servis-programi': {
    metaTitle: 'Paket Servis Programı: Telefon, Site ve Kurye Tek Ekranda',
    metaDescription:
      'Paket servis programı ne yapmalı, yemek platformları nasıl bağlanır, komisyonsuz sipariş nasıl alınır? HummyTummy’de bugün çalışanlar ve henüz açık olmayanlar tek tabloda.',
    answer:
      'Paket servis programı, telefondan, kendi sitenizden ve yemek platformlarından gelen siparişleri tek ekranda toplayan, mutfağa gönderen ve kuryeye atayan yazılımdır. İşe yaraması için üç şeyi yapmalıdır: arayan müşteriyi ve adresini tanımalı, siparişi elle ikinci kez yazdırmamalı, hangi paketin kimde ve ne kadar para olduğunu gün sonunda göstermelidir.',
    sections: [
      {
        heading: 'Paket servis programı hangi işleri yapmalı?',
        list: [
          'Telefon numarasından müşteriyi, son adresini ve geçmiş siparişini getirmeli.',
          'Paketi salon siparişleriyle aynı mutfak ekranına, ayırt edilecek biçimde düşürmeli.',
          'Kuryeye atamalı, yola çıkış ve teslim saatini tutmalı.',
          'Kapıda alınan nakit ve kartı kurye bazında ayırmalı.',
          'Kanal başına satışı göstermeli ki komisyonun size ne bıraktığını görebilesiniz.',
        ],
      },
      {
        heading: 'HummyTummy’de paket servis için bugün ne çalışıyor?',
        table: {
          head: ['İş', 'Durum'],
          rows: [
            ['Kasadan paket ve gel-al siparişi', 'Çalışıyor, her pakette'],
            ['Kendi sipariş linkinizden paket ve gel-al siparişi', 'Çalışıyor, her pakette, komisyon yok'],
            ['Sepetten WhatsApp ile sipariş', 'Çalışıyor, her pakette'],
            ['En az sipariş tutarı, teslimat ücreti, km ile teslimat alanı', 'Çalışıyor, her pakette'],
            ['Kendi kuryenize atama ve kurye ekranı', 'Çalışıyor, her pakette'],
            ['Arayan müşteriyi tanıma (Çağrı-ID)', 'Ek modül, bulut santral gerekir'],
            ['Yemeksepeti, Getir, Trendyol Yemek, Migros Yemek', 'Ön kayıt açık, platform onayı bekleniyor'],
            ['Kuryeyi haritada canlı izleme', 'Yok'],
          ],
        },
      },
      {
        heading: 'Yemek platformları tek ekrana nasıl bağlanır?',
        body: [
          'Bağlantı platformun onayıyla açılır: yazılım firması platformla entegrasyonunu tamamlar, restoran da kendi mağaza bilgilerini girer. Bir programı seçmeden önce, kullandığınız platformun o programda bugün çalışıp çalışmadığını yazılı sorun.',
          'HummyTummy’de bu onaylar sürüyor. Onay gelene kadar platform siparişini kasadan paket olarak girersiniz; raporda diğer siparişlerle birlikte görünür. Platformlar açıldığında Pro pakete dahil olacak.',
        ],
      },
      {
        heading: 'Komisyonsuz paket siparişi nasıl alınır?',
        body: [
          'Kendi sipariş linkinizi paylaşırsınız. HummyTummy’de online paket siparişini açtığınızda müşteri linkten menünüzü görür, adresini yazıp siparişi gönderir; sipariş doğrudan paket ekranınıza düşer ve sipariş başına komisyon alınmaz.',
          'Linki Google İşletme Profilinize, Instagram biyografinize, paketin üzerindeki karekoda ve WhatsApp otomatik yanıtınıza koyun. Platformdan gelen müşterinin ikinci siparişi buradan geçebilir.',
        ],
      },
      {
        heading: 'Platform fiyatı ile salon fiyatı farklı olabilir mi?',
        body: [
          'Programınız platforma ayrı fiyat gönderebiliyorsa evet. HummyTummy’de platform bağlantısının ayarında bir fark yüzdesi vardır: platforma giden menü, kendi fiyatınızın o kadar üstünde olur. Bu ayar platform bağlantısı açılınca işe yarar. Farklı fiyat uygulamadan önce platform sözleşmenizi kontrol edin.',
        ],
      },
    ],
    faq: [
      {
        q: 'Paket servis programı Yemeksepeti siparişini otomatik alır mı?',
        a: 'Platformla onaylı entegrasyonu olan programlar alır. HummyTummy’de Yemeksepeti, Getir, Trendyol Yemek ve Migros Yemek bağlantıları için onay süreci sürüyor, şu an ön kayıt alınıyor.',
      },
      {
        q: 'Kurye için ayrı uygulama gerekir mi?',
        a: 'Hayır. Kurye kendi hesabıyla tarayıcıdan girer, üzerindeki paketleri görür, müşteriyi arar, adresi haritada açar ve teslim edildi der.',
      },
      {
        q: 'Teslimat alanını sınırlayabilir miyim?',
        a: 'Evet. İşletmenizin konumunu haritada işaretleyip kaç kilometre içine teslim ettiğinizi seçersiniz. Alan dışındaki adresten sipariş alınmaz.',
      },
      {
        q: 'Paket siparişte içindekiler bilgisi vermek zorunda mıyım?',
        a: 'Tarım ve Orman Bakanlığı kılavuzuna göre mesafeli satışta içindekiler ve enerji bilgisi satın alma aşamasında verilmelidir. Tarihler işletme türüne göre değişir.',
      },
    ],
    sources: [LABELLING_GUIDE],
    related: [
      { label: 'Bulut mutfaklar için HummyTummy', href: '/bulut-mutfak' },
      { label: 'Entegrasyonların durumu', href: '/ozellikler/entegrasyonlar' },
      { label: 'Adisyon programı nasıl seçilir?', href: '/adisyon-programi' },
      { label: 'Menüde alerjen ve içindekiler zorunlu mu?', href: '/menude-alerjen-icindekiler-zorunlu-mu' },
    ],
    cta: {
      title: 'Kendi sipariş linkinizi bugün açın',
      text: 'Menünüzü girin, paket siparişini açın, linki paylaşın. 14 gün ücretsiz, kredi kartı istenmez.',
    },
  },

  'restoran-maliyet-hesaplama': {
    metaTitle: 'Restoran Maliyet Hesaplama: Porsiyon ve Satış Fiyatı Hesaplayıcı',
    metaDescription:
      'Porsiyon maliyetini, maliyet oranını ve KDV dahil satış fiyatını hesaplayın. Formüller, örnek hesap ve sayfada çalışan ücretsiz hesaplayıcı.',
    answer:
      'Bir yemeğin porsiyon maliyeti, içindeki her malzemenin kullanılan miktarı ile birim fiyatının çarpımlarının toplamıdır. Maliyet oranı, bu tutarın KDV hariç satış fiyatına bölünmesiyle bulunur. Satış fiyatını bulmak için porsiyon maliyetini hedef maliyet oranına bölün ve KDV ekleyin. Örnek: 90 TL maliyet, yüzde 30 hedef oran ve yüzde 10 KDV ile satış fiyatı 90 ÷ 0,30 × 1,10 = 330 TL olur.',
    sections: [
      {
        heading: 'Yemek maliyeti hesaplayıcı',
        body: ['Malzemeleri ve bir porsiyonda kullandığınız miktarı yazın. Sayılar yalnız tarayıcınızda kalır, kaydedilmez.'],
        calculator: true,
      },
      {
        heading: 'Porsiyon maliyeti nasıl hesaplanır?',
        body: [
          'Malzemenin aldığınız fiyatını kilogram, litre ya da adede çevirin, porsiyonda kullandığınız miktarla çarpın ve hepsini toplayın. Örneğin kilosu 600 TL olan etten 120 gram kullanıyorsanız et maliyeti 600 × 0,120 = 72 TL’dir.',
          'Fireyi unutmayın. 1 kg aldığınız sebzenin 800 gramı kullanılıyorsa gerçek kilogram fiyatı, ödediğiniz fiyatın 0,8’e bölümüdür. Hesaplayıcıdaki fire alanı bunu yapar.',
        ],
      },
      {
        heading: 'Maliyet oranını KDV dahil fiyattan mı hesaplamalıyım?',
        body: [
          'Hayır, KDV hariç fiyattan hesaplayın. KDV sizin geliriniz değildir. Lokanta, kafe ve pastane hizmetinde KDV yüzde 10, alkollü içeceklerde yüzde 20’dir. 330 TL’lik bir yemeğin KDV hariç fiyatı 330 ÷ 1,10 = 300 TL’dir; maliyeti 90 TL ise oran yüzde 30 olur.',
        ],
      },
      {
        heading: 'İyi bir maliyet oranı kaç olmalı?',
        body: [
          'Herkese uyan tek bir oran yoktur; kira, personel ve platform komisyonu işletmeden işletmeye değişir. Doğru soru, malzeme çıktıktan sonra kalan paranın sabit giderleri karşılayıp karşılamadığıdır.',
          'Orana tek başına bakmayın. Maliyet oranı yüzde 40 olan ama porsiyon başına 300 TL bırakan bir et yemeği, oranı yüzde 20 olup 60 TL bırakan bir içecekten daha çok kazandırabilir.',
        ],
      },
      {
        heading: 'Yemek platformu komisyonunu nasıl eklerim?',
        body: [
          'Komisyonu fiyattan düşülecek bir gider sayın. Satış fiyatından önce KDV’yi, sonra komisyonu ve malzeme maliyetini çıkarın; kalan, o kanaldaki brüt kazancınızdır. Aynı yemeğin salonda ve platformda bıraktığı para çoğu zaman farklıdır. Komisyon oranınız ve hesaplandığı tutar sözleşmenizde yazar.',
        ],
      },
      {
        heading: 'Bunu her ürün için elle yapmak zorunda mıyım?',
        body: [
          'Hayır. HummyTummy Pro pakette reçeteyi bir kez girersiniz; satış oldukça malzeme stoktan düşer, porsiyon maliyeti, maliyet oranı ve brüt kazanç ürün ürün görünür. Malzeme fiyatı değiştiğinde hangi yemeğin kazancı düştü, listede görürsünüz.',
        ],
      },
    ],
    faq: [
      {
        q: 'Maliyetten satış fiyatı nasıl bulunur?',
        a: 'Porsiyon maliyetini hedef maliyet oranına bölün, sonra KDV ekleyin. 90 TL maliyet ve yüzde 30 hedefle KDV hariç fiyat 300 TL, yüzde 10 KDV ile 330 TL olur.',
      },
      {
        q: 'Personel ve kira yemek maliyetine girer mi?',
        a: 'Porsiyon maliyetine yalnız malzeme girer. Personel, kira ve enerji genel giderdir; bunları malzemeden sonra kalan toplam kazançla karşılarsınız.',
      },
      {
        q: 'Maliyeti ne sıklıkla yeniden hesaplamalıyım?',
        a: 'Alış fiyatı değiştiğinde. En çok satan on ürününüzün reçetesini ayda bir gözden geçirmek, fiyat artışını zararını görmeden fark etmenizi sağlar.',
      },
    ],
    sources: [
      {
        label: 'Yeme içme hizmetlerinde KDV oranı sirküleri (27 Nisan 2024)',
        url: 'https://www.turmob.org.tr/ekutuphane/Read/09a9558f-8114-4e33-9183-673291c66773',
        publisher: 'TÜRMOB',
      },
    ],
    related: [
      { label: 'Stok ve reçete özellikleri', href: '/ozellikler/stok-envanter' },
      { label: 'Raporlar', href: '/ozellikler/raporlar' },
      { label: 'Kuver ve servis ücreti yasak mı?', href: '/kuver-servis-ucreti-yasak-mi' },
    ],
    cta: {
      title: 'Reçeteyi bir kez girin, maliyeti hep görün',
      text: 'Stok ve reçete maliyeti 14 günlük denemede açıktır. Kredi kartı istenmez.',
    },
  },
};
