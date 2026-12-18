import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { formatCurrency } from '../../lib/currency';

/**
 * Digital menu board for a TV (dijital menü panosu).
 *
 * Open `/menu-board/<tenantId>` in the TV's browser (or a Fire TV / Android
 * TV stick, or a mini-PC). It shows the same public menu as the QR menu,
 * large and landscape, cycles through the categories, and reloads the menu
 * every few minutes so price and availability changes reach the screen
 * without anyone touching the TV.
 *
 * Query options:
 *   ?categories=<id>,<id>  only these categories (one TV per section)
 *   ?seconds=12            time each page stays on screen (5–120)
 *   ?images=0              text-only board (better on small or far screens)
 *   ?theme=light           light background (default dark)
 */

interface BoardProduct {
  id: string;
  name: string;
  description?: string | null;
  price: number | string;
  image?: string | null;
  images?: { url: string }[];
  productImages?: { url: string }[];
  isAvailable?: boolean;
}

interface BoardCategory {
  id: string;
  name: string;
  products?: BoardProduct[];
}

interface BoardMenu {
  tenant: { id: string; name: string; currency?: string };
  settings?: { primaryColor?: string; logoUrl?: string | null };
  categories: BoardCategory[];
}

const REFRESH_MS = 3 * 60 * 1000;

function apiBase(): string {
  return import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
}

export function imageUrl(p: BoardProduct): string | null {
  const raw = p.image || p.images?.[0]?.url || p.productImages?.[0]?.url;
  if (!raw) return null;
  const path = raw.replace(/\\/g, '/');
  if (/^https?:\/\//.test(path)) return path;
  return `${apiBase().replace(/\/api$/, '')}/${path.replace(/^\//, '')}`;
}

/**
 * Split the visible categories into screen pages: a category with many
 * products is cut into several pages of at most `perPage` products, so every
 * item is readable from across the room.
 */
export function paginate(
  categories: BoardCategory[],
  perPage: number,
): { category: BoardCategory; products: BoardProduct[]; part: number; parts: number }[] {
  const pages: { category: BoardCategory; products: BoardProduct[]; part: number; parts: number }[] = [];
  for (const category of categories) {
    const products = (category.products ?? []).filter((p) => p.isAvailable !== false);
    if (products.length === 0) continue;
    const parts = Math.ceil(products.length / perPage);
    for (let i = 0; i < parts; i++) {
      pages.push({
        category,
        products: products.slice(i * perPage, (i + 1) * perPage),
        part: i + 1,
        parts,
      });
    }
  }
  return pages;
}

export default function MenuBoardPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const [search] = useSearchParams();
  const [menu, setMenu] = useState<BoardMenu | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [clock, setClock] = useState(() => new Date());

  const showImages = search.get('images') !== '0';
  const light = search.get('theme') === 'light';
  const seconds = Math.min(120, Math.max(5, Number(search.get('seconds')) || 12));
  const onlyCategories = useMemo(
    () =>
      (search.get('categories') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [search],
  );

  // Load + refresh the menu. A failed refresh keeps the last good menu on
  // screen; a TV should never go blank because the Wi-Fi blinked.
  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    const load = async () => {
      try {
        const { data } = await axios.get<BoardMenu>(
          `${apiBase()}/qr-menu/${encodeURIComponent(tenantId)}?t=${Date.now()}`,
        );
        if (!alive) return;
        setMenu(data);
        setError(null);
      } catch {
        if (alive) setError('Menü yüklenemedi, yeniden deneniyor…');
      }
    };
    load();
    const id = window.setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [tenantId]);

  const pages = useMemo(() => {
    const cats = (menu?.categories ?? []).filter(
      (c) => onlyCategories.length === 0 || onlyCategories.includes(c.id),
    );
    return paginate(cats, showImages ? 8 : 14);
  }, [menu, onlyCategories, showImages]);

  useEffect(() => {
    if (pages.length <= 1) return;
    const id = window.setInterval(() => setPageIndex((i) => (i + 1) % pages.length), seconds * 1000);
    return () => window.clearInterval(id);
  }, [pages.length, seconds]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 30_000);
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

  const currency = menu?.tenant.currency ?? 'TRY';
  const accent = menu?.settings?.primaryColor || '#f97316';
  const current = pages.length ? pages[pageIndex % pages.length] : null;
  const bg = light ? 'bg-white text-slate-900' : 'bg-slate-950 text-white';
  const sub = light ? 'text-slate-500' : 'text-slate-400';

  if (!menu) {
    return (
      <div className={`flex h-screen w-screen items-center justify-center ${bg}`}>
        <p className="text-3xl">{error ?? 'Menü yükleniyor…'}</p>
      </div>
    );
  }

  return (
    <div className={`flex h-screen w-screen flex-col overflow-hidden ${bg}`} style={{ cursor: 'none' }}>
      <header className="flex items-center justify-between px-[3vw] py-[2vh]">
        <h1 className="text-[3.2vw] font-extrabold tracking-tight">{menu.tenant.name}</h1>
        <div className="text-right">
          {current && (
            <div className="text-[2.4vw] font-bold" style={{ color: accent }}>
              {current.category.name}
              {current.parts > 1 && (
                <span className={`ml-3 text-[1.4vw] font-medium ${sub}`}>
                  {current.part}/{current.parts}
                </span>
              )}
            </div>
          )}
          <div className={`text-[1.3vw] ${sub}`}>
            {clock.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      </header>

      <main className="flex-1 px-[3vw] pb-[3vh]">
        {!current ? (
          <p className="text-[2.5vw]">Menüde gösterilecek ürün yok.</p>
        ) : showImages ? (
          <div className="grid h-full grid-cols-4 grid-rows-2 gap-[1.5vw]">
            {current.products.map((p) => {
              const img = imageUrl(p);
              return (
                <div
                  key={p.id}
                  className={`flex flex-col overflow-hidden rounded-2xl ${light ? 'bg-slate-100' : 'bg-slate-900'}`}
                >
                  <div className="relative min-h-0 flex-1">
                    {img ? (
                      <img src={img} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <div className="absolute inset-0" style={{ background: `${accent}22` }} />
                    )}
                  </div>
                  <div className="flex items-end justify-between gap-2 px-[1vw] py-[1.2vh]">
                    <span className="text-[1.6vw] font-semibold leading-tight">{p.name}</span>
                    <span className="whitespace-nowrap text-[1.8vw] font-extrabold" style={{ color: accent }}>
                      {formatCurrency(Number(p.price), currency)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <ul className="grid h-full grid-flow-col grid-cols-2 grid-rows-7 gap-x-[4vw]">
            {current.products.map((p) => (
              <li key={p.id} className="flex items-baseline gap-3 border-b border-dashed border-slate-600/40">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[2vw] font-semibold">{p.name}</span>
                  {p.description && (
                    <span className={`block truncate text-[1.1vw] ${sub}`}>{p.description}</span>
                  )}
                </span>
                <span className="whitespace-nowrap text-[2.1vw] font-extrabold" style={{ color: accent }}>
                  {formatCurrency(Number(p.price), currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </main>

      {pages.length > 1 && (
        <footer className="flex justify-center gap-2 pb-[2vh]">
          {pages.map((_, i) => (
            <span
              key={i}
              className="h-2 w-8 rounded-full"
              style={{ background: i === pageIndex % pages.length ? accent : light ? '#cbd5e1' : '#334155' }}
            />
          ))}
        </footer>
      )}
    </div>
  );
}
