import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { formatCurrency } from '../../lib/currency';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';
import { buildMenuTheme, themeStyle } from '../../features/qr-menu/theme';
import type { Product } from '../../types';
import {
  boardPhoto,
  boardUnit,
  cardGrid,
  DEFAULT_SECONDS,
  listGrid,
  paginate,
  type BoardCategory,
} from './boardLayout';

/**
 * Digital menu board for a TV (dijital menü panosu).
 *
 * Open `/menu-board/<tenantId>` in the TV's browser (or a Fire TV / Android
 * TV stick, or a mini-PC). It shows the same public menu as the QR menu,
 * large, on a lying or standing screen, cycles through the categories, and
 * reloads the menu every few minutes so price and availability changes reach
 * the screen without anyone touching the TV.
 *
 * Query options (the QR page's "TV" tab writes them):
 *   ?categories=<id>,<id>  only these categories (one TV per section)
 *   ?seconds=12            time each page stays on screen (5–120)
 *   ?images=0              text-only board (better on small or far screens)
 *   ?theme=light           light background (default dark)
 */

interface BoardMenu {
  tenant: { id: string; name: string; currency?: string };
  settings?: { primaryColor?: string };
  categories: BoardCategory[];
}

const REFRESH_MS = 3 * 60 * 1000;
const DARK_PAGE = { secondaryColor: '#FAFAF9', backgroundColor: '#12110F' };
/** Narrower than any TV: someone opened the board on a phone. */
const PHONE_WIDTH = 600;
const PHONE_NOTE_HEIGHT = 80;
/** Longer names are set smaller, on two lines, instead of being cut off. */
const LONG_NAME = 24;

const apiBase = (): string => import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

/** Length in board units, see `boardUnit`. */
const u = (n: number) => `calc(var(--u) * ${n})`;

export default function MenuBoardPage() {
  const { t, i18n } = useTranslation('common');
  const { tenantId } = useParams<{ tenantId: string }>();
  const [search] = useSearchParams();
  const [menu, setMenu] = useState<BoardMenu | null>(null);
  const [failed, setFailed] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [clock, setClock] = useState(() => new Date());
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });

  const showImages = search.get('images') !== '0';
  const light = search.get('theme') === 'light';
  const seconds = Math.min(120, Math.max(5, Number(search.get('seconds')) || DEFAULT_SECONDS));
  const onlyCategories = useMemo(
    () =>
      (search.get('categories') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [search],
  );

  useEffect(() => {
    const measure = () => {
      const el = root.current;
      setSize({
        w: el?.clientWidth || window.innerWidth,
        h: el?.clientHeight || window.innerHeight,
      });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Load + refresh the menu. A failed refresh keeps the last good menu on
  // screen; a TV should never go blank because the Wi-Fi blinked.
  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    let timer = 0;
    let loaded = false;
    const load = async () => {
      try {
        const { data } = await axios.get<BoardMenu>(
          `${apiBase()}/qr-menu/${encodeURIComponent(tenantId)}?t=${Date.now()}`,
        );
        if (!alive) return;
        loaded = true;
        setMenu(data);
        setBroken(new Set());
      } catch {
        if (alive) setFailed(true);
      }
      // Nothing on screen yet: do not leave the TV on an error for minutes.
      if (alive) timer = window.setTimeout(load, loaded ? REFRESH_MS : 10_000);
    };
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [tenantId]);

  const portrait = size.h > size.w;
  const pages = useMemo(() => {
    const cats = (menu?.categories ?? []).filter(
      (c) => onlyCategories.length === 0 || onlyCategories.includes(c.id),
    );
    return paginate(cats, { portrait, showImages, broken });
  }, [menu, onlyCategories, portrait, showImages, broken]);

  useEffect(() => {
    if (pages.length <= 1) return;
    const id = window.setInterval(() => setPageIndex((i) => (i + 1) % pages.length), seconds * 1000);
    return () => window.clearInterval(id);
  }, [pages.length, seconds]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  // Keep the TV awake where the browser allows it.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, []);

  // The restaurant's colour, moved until it reads on this background.
  const theme = useMemo(
    () => buildMenuTheme({ primaryColor: menu?.settings?.primaryColor, ...(light ? {} : DARK_PAGE) }),
    [menu, light],
  );
  const phone = Math.min(size.w, size.h) < PHONE_WIDTH;
  const frame = {
    ...themeStyle(theme),
    '--u': `${boardUnit(size.w, size.h - (phone ? PHONE_NOTE_HEIGHT : 0))}px`,
    cursor: phone ? undefined : 'none',
  } as CSSProperties;

  const active = pages.length ? pageIndex % pages.length : 0;
  const current = pages[active];
  // Same wording as the guest menu: per kilo, "from" and the campaign's old price.
  const price = (p: Product) => {
    const money = (value: number) => formatCurrency(Number(value), menu?.tenant.currency ?? 'TRY');
    return (
      <>
        {p.productType === 'COMBO' && (
          <span className="text-[0.6em] font-normal text-qr-muted">{t('qrMenu.startingFrom')} </span>
        )}
        {p.campaignActive && p.listPrice != null && (
          <s className="text-[0.6em] font-normal text-qr-muted">{money(p.listPrice)}</s>
        )}{' '}
        <bdi>{money(p.price)}</bdi>
        {p.soldByWeight && (
          <span className="text-[0.6em] font-normal text-qr-muted"> / {t('dish.kg')}</span>
        )}
      </>
    );
  };

  const grid =
    current &&
    (current.photos ? cardGrid : listGrid)(current.products.length, portrait);
  // Few dishes are written larger; the unit budget is the space under the title.
  const rowUnits = grid ? Math.min(9, (portrait ? 72 : 36) / grid.rows) : 0;
  const nameUnits = Math.min(3.2, Math.max(1.7, rowUnits * 0.42));

  return (
    <div ref={root} className="fixed inset-0 flex flex-col overflow-hidden" style={frame}>
      {!menu ? (
        <p className="m-auto px-6 text-center" style={{ fontSize: u(2.4) }}>
          {failed ? t('menuBoard.loadFailed') : t('menuBoard.loading')}
        </p>
      ) : (
        <>
          <header
            className="flex shrink-0 items-center justify-between bg-qr-primary text-qr-on-primary"
            style={{ padding: `${u(1.8)} ${u(3.5)}` }}
          >
            <h1 className="min-w-0 truncate font-bold leading-tight" style={{ fontSize: u(2.6) }}>
              <bdi>{menu.tenant.name}</bdi>
            </h1>
            <time className="shrink-0 tabular-nums" style={{ fontSize: u(2), marginInlineStart: u(2) }}>
              {clock.toLocaleTimeString(i18n.language, {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
            </time>
          </header>

          {!current || !grid ? (
            <p className="m-auto px-6 text-center" style={{ fontSize: u(2.6) }}>
              {t('menuBoard.empty')}
            </p>
          ) : (
            <main
              key={`${current.category.id}-${current.part}`}
              className="flex min-h-0 flex-1 flex-col"
              style={{ padding: `${u(2)} ${u(3.5)} ${u(2)}` }}
            >
              <h2
                className="shrink-0 truncate font-bold leading-tight text-qr-accent"
                style={{ fontSize: u(3.8), marginBottom: u(1.6) }}
              >
                <bdi>{current.category.name}</bdi>
                {current.parts > 1 && (
                  <span className="font-medium text-qr-muted" style={{ fontSize: u(1.8), marginInlineStart: u(1.4) }}>
                    {current.part}/{current.parts}
                  </span>
                )}
              </h2>

              {current.photos ? (
                <ul
                  className="grid min-h-0 flex-1"
                  style={{
                    gap: u(1.4),
                    // One photo across a whole TV would be cropped to a strip.
                    maxWidth: grid.cols === 1 ? u(50) : undefined,
                    gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
                  }}
                >
                  {current.products.map((p) => {
                    const photo = boardPhoto(p, broken);
                    return (
                      <li
                        key={p.id}
                        className="flex min-h-0 flex-col overflow-hidden bg-qr-surface"
                        style={{ borderRadius: u(1) }}
                      >
                        {photo && (
                          <div className="relative min-h-0 flex-1">
                            <img
                              src={menuImageUrl(photo) ?? undefined}
                              alt=""
                              className="absolute inset-0 h-full w-full object-cover"
                              onError={() => setBroken((prev) => new Set(prev).add(photo))}
                            />
                          </div>
                        )}
                        <div
                          className={photo ? 'shrink-0' : 'm-auto text-center'}
                          style={{ padding: `${u(1)} ${u(1.3)}` }}
                        >
                          <bdi
                            className="line-clamp-2 font-semibold leading-tight"
                            style={{ fontSize: u(photo ? 1.9 : 2.4) }}
                          >
                            {p.name}
                          </bdi>
                          <span className="block font-bold leading-tight text-qr-accent" style={{ fontSize: u(2.1), marginTop: u(0.4) }}>
                            {price(p)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <ul
                  className="grid min-h-0 grid-flow-col content-start"
                  style={{
                    columnGap: u(5),
                    gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${grid.rows}, ${u(rowUnits)})`,
                  }}
                >
                  {current.products.map((p) => {
                    const long = p.name.length > LONG_NAME;
                    return (
                      <li
                        key={p.id}
                        className="flex min-w-0 items-center justify-between border-b border-qr-line"
                        style={{ gap: u(2) }}
                      >
                        <span className="min-w-0">
                          <bdi
                            className="line-clamp-2 font-semibold leading-tight"
                            style={{ fontSize: u(long ? nameUnits * 0.74 : nameUnits) }}
                          >
                            {p.name}
                          </bdi>
                          {p.description && rowUnits >= (long ? 8 : 5) && (
                            <bdi
                              className="block truncate leading-snug text-qr-muted"
                              style={{ fontSize: u(Math.max(1.4, nameUnits * 0.55)), marginTop: u(0.3) }}
                            >
                              {p.description}
                            </bdi>
                          )}
                        </span>
                        <span className="shrink-0 font-bold tabular-nums text-qr-accent" style={{ fontSize: u(nameUnits) }}>
                          {price(p)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </main>
          )}

          {pages.length > 1 && (
            <footer className="flex shrink-0 justify-center" style={{ gap: u(0.8), paddingBottom: u(1.8) }} aria-hidden>
              {pages.map((_, i) => (
                <span
                  key={i}
                  className={i === active ? 'bg-qr-accent' : 'bg-qr-line'}
                  style={{ width: u(i === active ? 3 : 1), height: u(0.6), borderRadius: u(0.3) }}
                />
              ))}
            </footer>
          )}

          {phone && (
            <p className="shrink-0 border-t border-qr-line bg-qr-surface px-4 pt-3 text-center text-sm text-qr-ink pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {t('menuBoard.phoneNote')}{' '}
              <Link to={`/qr-menu/${tenantId}`} className="inline-block py-1 font-semibold text-qr-accent underline underline-offset-4">
                {t('menuBoard.openGuestMenu')}
              </Link>
            </p>
          )}
        </>
      )}
    </div>
  );
}
