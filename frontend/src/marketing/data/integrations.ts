// Comprehensive integration catalog. `entegre` = real, code-verified adapters
// live today; `yakinda` = roadmap / certification-pending (user confirms brands);
// `noIntegration` = how the product works when a category isn't integrated.
// Brand logos are user-supplied later — the page shows a monogram placeholder
// until then.

import {
  Truck,
  FileText,
  CreditCard,
  Cpu,
  Bike,
  Plug,
  type LucideIcon,
} from "lucide-react";

export type IntegrationStatus = "entegre" | "yakinda";

export interface Brand {
  name: string;
  status: IntegrationStatus;
  note?: string;
  /** Public path to the brand logo (128px PNG under /brand/logos/). */
  logo?: string;
}

export interface IntegrationGroup {
  key: string;
  title: string;
  desc: string;
  icon: LucideIcon;
  brands: Brand[];
  noIntegration: string; // "entegrasyon yoksa nasıl çalışır"
}

export const INTEGRATION_GROUPS: IntegrationGroup[] = [
  {
    key: "teslimat",
    title: "Teslimat Platformları",
    desc: "Online sipariş platformlarındaki siparişler tek panelde birleşir; menünüzü ve fiyatlarınızı da tek yerden tüm platformlara gönderirsiniz — ayrı tabletlerle uğraşmazsınız.",
    icon: Truck,
    brands: [
      {
        name: "Yemeksepeti",
        status: "yakinda",
        note: "Ön kayıt açık — platform onayı bekleniyor",
        logo: "/brand/logos/yemeksepeti.png",
      },
      {
        name: "Getir",
        status: "yakinda",
        note: "Ön kayıt açık — platform onayı bekleniyor",
        logo: "/brand/logos/getir.png",
      },
      {
        name: "Trendyol Yemek",
        status: "yakinda",
        note: "Ön kayıt açık — platform onayı bekleniyor",
        logo: "/brand/logos/trendyol.png",
      },
      // v3.6.8: Migros is no longer the odd one out. The three per-platform
      // SKUs folded into `delivery_platforms` (₺2.499/yr) and Migros is one of
      // the four vendors it grants — which matches what the domain-wide route
      // gate (`@RequiresIntegration("delivery")`, no provider) always did.
      {
        name: "Migros Yemek",
        status: "yakinda",
        note: "Ön kayıt açık — platform onayı bekleniyor",
        logo: "/brand/logos/migros.png",
      },
      {
        name: "Semt",
        status: "yakinda",
        note: "Entegrasyon yakında — ücretsiz",
      },
    ],
    noIntegration:
      "Platform entegrasyonu açık değilse siparişleri POS’a hızlıca kendiniz girersiniz; tüm kanallar yine tek adisyon akışında toplanır.",
  },
  {
    key: "muhasebe",
    title: "Muhasebe & e-Fatura",
    desc: "Ödenen siparişler e-Fatura/e-Arşiv sağlayıcınıza otomatik akar; muhasebe senkron kalır.",
    icon: FileText,
    brands: [
      { name: "Nilvera", status: "entegre" },
      { name: "Paraşüt", status: "entegre", logo: "/brand/logos/parasut.png" },
      { name: "Foriba", status: "entegre", logo: "/brand/logos/foriba.png" },
      { name: "Logo", status: "entegre" },
    ],
    noIntegration:
      "Sağlayıcı tanımlı değilse satış faturaları sistem içinde oluşturulur ve dışa aktarılır; bir sağlayıcı bağladığınız anda e-Fatura/e-Arşiv kesimi otomatikleşir.",
  },
  {
    key: "odeme",
    title: "Ödeme",
    desc: "Online tahsilat ile lisans ve modül ödemeleri güvenli altyapıyla; kasada nakit/kart ödemeleri adisyona işlenir.",
    icon: CreditCard,
    brands: [
      { name: "PayTR", status: "entegre", logo: "/brand/logos/paytr.png" },
      { name: "Havale / EFT", status: "entegre", note: "Manuel onaylı" },
    ],
    noIntegration:
      "Online tahsilat PayTR ile yapılır; kasada veya kapıda alınan nakit ve kart ödemelerini adisyona kayıt olarak işlersiniz.",
  },
  {
    key: "okc",
    title: "ÖKC / Yazarkasa",
    desc: "GMP-3 uyumlu yeni nesil yazarkasa ile mali fiş; üretici onayı alındıkça marka marka devreye alınır.",
    icon: Cpu,
    brands: [
      {
        name: "Hugin",
        status: "yakinda",
        note: "Planlanıyor",
        logo: "/brand/logos/hugin.png",
      },
      {
        name: "Beko",
        status: "yakinda",
        note: "Planlanıyor",
        logo: "/brand/logos/beko.png",
      },
      {
        name: "Paygo SP630",
        status: "yakinda",
        note: "Planlanıyor",
      },
    ],
    noIntegration:
      "Yazarkasa bağlı değilken adisyon ve fişler ESC/POS termal yazıcıdan basılır; ödeme kayıtları adisyonda tutulur.",
  },
  {
    key: "kurye",
    title: "Kurye & Teslimat Takibi",
    desc: "Siparişi tek dokunuşla yönetin: hazırlık süresiyle kabul edin, sebep belirterek reddedin; “hazırlanıyor” ve “hazır/kuryeye hazır” durumları platforma otomatik bildirilir. Teslimatı platform kuryesi taşır.",
    icon: Bike,
    brands: [
      {
        name: "Yemeksepeti kuryesi",
        status: "yakinda",
        note: "Kurye aldı / teslim edildi otomatik işlenir",
        logo: "/brand/logos/yemeksepeti.png",
      },
      {
        name: "Trendyol Yemek kuryesi",
        status: "yakinda",
        note: "Kurye aldı / teslim edildi otomatik işlenir",
        logo: "/brand/logos/trendyol.png",
      },
      {
        name: "Getir kuryesi",
        status: "yakinda",
        note: "“Kuryeye hazır” bildirimi (handover)",
        logo: "/brand/logos/getir.png",
      },
      {
        name: "Migros Yemek kuryesi",
        status: "yakinda",
        note: "“Hazır” bildirimi ile teslim",
        logo: "/brand/logos/migros.png",
      },
      { name: "Kendi kuryenize sipariş atama", status: "entegre", note: "Kurye ekranı: ara, haritada aç, teslim et" },
      { name: "Canlı GPS kurye takibi", status: "yakinda" },
    ],
    noIntegration:
      "Kendi kuryenizle teslimatta siparişi paket sipariş olarak açar, hazır/teslim edildi durumlarını adisyondan işlersiniz. Paket servis ekranından siparişi kendi kuryenize atarsınız; kurye kendi ekranında adresi haritada açar ve “teslim edildi” der. Canlı GPS takibi yol haritamızda.",
  },
  {
    key: "diger",
    title: "Geliştirici & Ekran",
    desc: "Üçüncü taraf ekranlar için Partner Ekran API’si, kendi sistemleriniz için giden webhook’lar.",
    icon: Plug,
    brands: [
      { name: "Partner Ekran API", status: "entegre" },
      { name: "Webhooks (olay bildirimleri)", status: "entegre" },
    ],
    noIntegration:
      "API/webhook kullanmasanız da sistem tam çalışır; ihtiyaç doğduğunda giden webhook adresinizi tanımlar, harici ekranlar için Partner Ekran API anahtarı oluşturursunuz.",
  },
];

// Sister companies — user supplies real descriptions + logos later.
export interface SisterCompany {
  name: string;
  tagline: string;
  desc: string;
}

export const SISTER_COMPANIES: SisterCompany[] = [
  {
    name: "Efruze",
    tagline: "Grup şirketi",
    desc: "Aynı çatı altında üreten kardeş markalarımızdan. Detaylı tanıtım içeriği hazırlanıyor.",
  },
  {
    name: "Figurunica",
    tagline: "Grup şirketi",
    desc: "Aynı çatı altında üreten kardeş markalarımızdan. Detaylı tanıtım içeriği hazırlanıyor.",
  },
];
