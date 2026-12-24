/**
 * Routes that exist in Turkish only.
 *
 * Two kinds of page live here: answers about Turkish tax regulation, which have
 * no audience in another language, and the module/sector copy ported out of the
 * SPA, where machine-translating ~23,000 words would ship thin content in four
 * languages and do net harm.
 *
 * Each page enforces this itself — generateStaticParams emits `tr` alone and the
 * other locales notFound(). This list exists so the language switcher knows it
 * too: it hides itself on these pages, where no other language has a
 * counterpart to switch to.
 *
 * Add a route here in the same change that makes it Turkish-only.
 */
const TR_ONLY_PREFIXES = [
  '/e-adisyon-zorunlu-mu',
  '/karekod-rehberi',
  '/restoran-yazilimi-fiyatlari',
  '/rehber',
  '/adisyon-programi',
  '/paket-servis-programi',
  '/menude-alerjen-icindekiler-zorunlu-mu',
  '/kuver-servis-ucreti-yasak-mi',
  '/restoran-maliyet-hesaplama',
  '/ozellikler',
  '/cozumler',
] as const;

/** `pathname` is locale-less, as returned by next-intl's usePathname(). */
export function isTurkishOnlyRoute(pathname: string): boolean {
  return TR_ONLY_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
