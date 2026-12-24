import { Link } from "react-router-dom";
import { ChefHat } from "lucide-react";
import { display } from "../theme";
import { MODULES } from "../data/modules";

/** Pages of the content site (landing/), outside this app's router. */
const GUIDES = [
  ["adisyon-programi", "Adisyon programı nedir?"],
  ["menude-alerjen-icindekiler-zorunlu-mu", "Menüde alerjen ve kalori zorunlu mu?"],
  ["kuver-servis-ucreti-yasak-mi", "Kuver ve servis ücreti yasak mı?"],
  ["restoran-maliyet-hesaplama", "Yemek maliyeti hesaplama"],
  ["paket-servis-programi", "Paket servis programı"],
  ["e-adisyon-zorunlu-mu", "e-Adisyon zorunlu mu?"],
  ["restoran-yazilimi-fiyatlari", "Restoran yazılımı fiyatları"],
  ["rehber", "Bütün rehberler"],
] as const;

export default function MarketingFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-[#ecdccd] bg-[#fdf0e3]">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-5">
        <div className="max-w-xs">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#d4490a] text-white">
              <ChefHat className="h-4 w-4" />
            </span>
            <span className="font-semibold text-[#2c1226]" style={display}>
              HummyTummy
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#6b5163]">
            Bulut tabanlı restoran yönetim sistemi — QR menü, POS, mutfak ekranı
            (KDS), sipariş, masa ve stok yönetimi tek panelde.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#2c1226]">Özellikler</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {MODULES.map((m) => (
              <li key={m.slug}>
                <Link
                  to={`/ozellikler/${m.slug}`}
                  className="text-[#6b5163] transition hover:text-[#2c1226]"
                >
                  {m.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#2c1226]">Rehber</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {GUIDES.map(([slug, title]) => (
              <li key={slug}>
                <a
                  href={`/tr/${slug}`}
                  className="text-[#6b5163] transition hover:text-[#2c1226]"
                >
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#2c1226]">Kurumsal</h3>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link
                to="/ozellikler"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Tüm Özellikler
              </Link>
            </li>
            <li>
              <Link
                to="/kurumsal"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Hakkımızda
              </Link>
            </li>
            <li>
              <Link
                to="/entegrasyonlar"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Entegrasyonlar
              </Link>
            </li>
            <li>
              <Link
                to="/fiyatlandirma"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Fiyatlandırma
              </Link>
            </li>
            <li>
              <Link
                to="/register"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Ücretsiz Dene
              </Link>
            </li>
            <li>
              <a
                href="https://help.hummytummy.com"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Yardım Merkezi
              </a>
            </li>
            <li>
              <a
                href="https://developer.hummytummy.com"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Geliştirici
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#2c1226]">Yasal</h3>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link
                to="/privacy"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Gizlilik Politikası
              </Link>
            </li>
            <li>
              <Link to="/terms" className="text-[#6b5163] hover:text-[#2c1226]">
                Kullanım Şartları
              </Link>
            </li>
            <li>
              <Link
                to="/legal/kvkk"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                KVKK
              </Link>
            </li>
            <li>
              <Link
                to="/legal/distance-sales"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                Mesafeli Satış
              </Link>
            </li>
            <li>
              <Link
                to="/legal/refund-policy"
                className="text-[#6b5163] hover:text-[#2c1226]"
              >
                İade Politikası
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-[#ecdccd] py-5 text-center text-xs text-[#806b7a]">
        © {year} HummyTummy · Tüm hakları saklıdır.
      </div>
    </footer>
  );
}
