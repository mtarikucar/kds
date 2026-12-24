import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ShoppingBag, UtensilsCrossed, Plus, Minus, Trash2, ArrowLeft, CheckCircle2 } from 'lucide-react';
import ProductDetailModalWithCart from '../qr-menu/ProductDetailModalWithCart';
import { useCartStore } from '../../store/cartStore';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';
import { buildMenuTheme, onWhiteCard, themeStyle } from '../../features/qr-menu/theme';
import { formatCurrency } from '../../lib/utils';
import type { Product } from '../../types';
import {
  clearKioskTokens,
  createKioskClient,
  readKioskTokens,
} from '../../features/kiosk/kioskClient';

/** Back to the welcome screen after this long without a touch. */
export const KIOSK_IDLE_MS = 90_000;
/** How long the "order received" screen stays up. */
const DONE_SCREEN_MS = 20_000;

type Step = 'welcome' | 'menu' | 'review' | 'done';
type Dining = 'COUNTER' | 'TAKEAWAY';

interface KioskMenu {
  tenant: { name: string; currency?: string };
  settings: { primaryColor: string; secondaryColor: string; logoUrl: string | null; showImages: boolean };
  categories: Array<{ id: string; name: string; products: Product[] }>;
}

/** Short, callable order number: the last 4 characters of the order number. */
export const shortOrderNumber = (orderNumber: string) =>
  orderNumber.replace(/[^0-9A-Za-z]/g, '').slice(-4).toUpperCase();

/**
 * Self-order kiosk. Full-screen, touch-first: welcome → eat in / take away →
 * menu → review → "order received, pay at the counter" with a big number.
 * Any idle period resets to the welcome screen with an empty cart, so the
 * next guest never sees someone else's basket.
 */
export default function KioskPage() {
  const { t } = useTranslation('common');
  const [paired, setPaired] = useState(() => !!readKioskTokens());
  const client = useMemo(() => createKioskClient(() => setPaired(false)), []);

  const [step, setStep] = useState<Step>('welcome');
  const [dining, setDining] = useState<Dining>('COUNTER');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const [placedNumber, setPlacedNumber] = useState<string | null>(null);

  const items = useCartStore((s) => s.items);
  const updateQty = useCartStore((s) => s.updateItemQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const clearCart = useCartStore((s) => s.clearCart);
  const total = useCartStore((s) => s.getTotal());

  const { data: menu, isLoading, isError } = useQuery({
    queryKey: ['kiosk', 'menu'],
    queryFn: async () => (await client.get<KioskMenu>('/v1/display/menu')).data,
    enabled: paired,
    refetchInterval: 5 * 60_000,
  });
  const currency = menu?.tenant.currency ?? 'TRY';
  // White screens with white button text: a pale brand colour would vanish.
  const primary = onWhiteCard(menu?.settings.primaryColor);

  const reset = useCallback(() => {
    clearCart();
    setSelected(null);
    setPlacedNumber(null);
    setActiveCategory(null);
    setStep('welcome');
  }, [clearCart]);

  // Idle reset: any touch/keypress restarts the timer.
  const idleTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (step === 'welcome') return;
    const arm = () => {
      clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(reset, step === 'done' ? DONE_SCREEN_MS : KIOSK_IDLE_MS);
    };
    arm();
    const events = ['pointerdown', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, arm));
    return () => {
      clearTimeout(idleTimer.current);
      events.forEach((e) => window.removeEventListener(e, arm));
    };
  }, [step, reset]);

  const placeOrder = useMutation({
    mutationFn: async () =>
      (
        await client.post<{ orderNumber: string }>('/v1/display/orders', {
          type: dining,
          notes: dining === 'TAKEAWAY' ? t('kiosk.noteTakeaway') : t('kiosk.noteEatIn'),
          items: items.map((it) => ({
            productId: it.product.id,
            quantity: it.quantity,
            ...(it.notes ? { notes: it.notes } : {}),
            ...(it.modifiers.length
              ? { modifiers: it.modifiers.map((m) => ({ modifierId: m.id, quantity: m.quantity })) }
              : {}),
            ...(it.comboSelections ? { comboSelections: it.comboSelections } : {}),
          })),
        })
      ).data,
    onSuccess: (order) => {
      clearCart();
      setPlacedNumber(shortOrderNumber(order.orderNumber ?? ''));
      setStep('done');
    },
  });

  // Hidden exit for staff: hold the restaurant name for 5 seconds.
  const holdTimer = useRef<ReturnType<typeof setTimeout>>();
  const startHold = () => {
    holdTimer.current = setTimeout(() => {
      if (window.confirm(t('kiosk.exitConfirm'))) {
        clearKioskTokens();
        reset();
        setPaired(false);
      }
    }, 5000);
  };
  const endHold = () => clearTimeout(holdTimer.current);

  if (!paired) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 p-8 text-center bg-slate-50">
        <h1 className="text-2xl font-bold text-slate-900">{t('kiosk.notPairedTitle')}</h1>
        <p className="text-slate-600 max-w-md">{t('kiosk.notPairedBody')}</p>
        <Link to="/admin/kiosk" className="text-primary-700 underline">{t('kiosk.setupLink')}</Link>
      </div>
    );
  }

  const header = (
    <div className="flex items-center justify-between px-6 py-4 border-b bg-white select-none">
      <div
        className="flex items-center gap-3"
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
      >
        {menu?.settings.logoUrl && <img src={menuImageUrl(menu.settings.logoUrl)!} alt="" className="h-10 w-10 rounded-lg object-cover" />}
        <span className="text-xl font-bold text-slate-900">{menu?.tenant.name}</span>
      </div>
      {step !== 'welcome' && step !== 'done' && (
        <button type="button" onClick={reset} className="text-sm text-slate-500 underline">
          {t('kiosk.startOver')}
        </button>
      )}
    </div>
  );

  if (step === 'welcome') {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-slate-50">
        {header}
        <div className="flex-1 flex flex-col items-center justify-center gap-10 p-8">
          <h1 className="text-4xl md:text-5xl font-bold text-slate-900 text-center">{t('kiosk.welcome')}</h1>
          {isError && <p className="text-red-600">{t('kiosk.menuError')}</p>}
          <div className="grid gap-6 sm:grid-cols-2 w-full max-w-3xl">
            {([
              ['COUNTER', UtensilsCrossed, 'kiosk.eatIn'],
              ['TAKEAWAY', ShoppingBag, 'kiosk.takeAway'],
            ] as const).map(([mode, Icon, label]) => (
              <button
                key={mode}
                type="button"
                disabled={isLoading || !menu}
                onClick={() => {
                  setDining(mode);
                  setStep('menu');
                }}
                className="flex flex-col items-center gap-4 rounded-3xl bg-white border-2 border-slate-200 p-10 text-2xl font-semibold text-slate-900 shadow-sm active:scale-95 transition disabled:opacity-50"
                style={{ borderColor: primary }}
              >
                <Icon className="h-16 w-16" style={{ color: primary }} />
                {t(label)}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (step === 'done') {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-slate-50">
        {header}
        <div className="flex-1 flex flex-col items-center justify-center gap-6 p-8 text-center">
          <CheckCircle2 className="h-20 w-20 text-emerald-600" />
          <h1 className="text-3xl font-bold text-slate-900">{t('kiosk.doneTitle')}</h1>
          <p className="text-lg text-slate-600">{t('kiosk.yourNumber')}</p>
          <p className="text-8xl font-black tabular-nums" style={{ color: primary }} data-testid="kiosk-number">
            {placedNumber}
          </p>
          <p className="text-xl text-slate-700">{t('kiosk.payAtCounter')}</p>
          <button type="button" onClick={reset} className="mt-6 rounded-2xl px-8 py-4 text-xl font-semibold text-white" style={{ background: primary }}>
            {t('kiosk.newOrder')}
          </button>
        </div>
      </div>
    );
  }

  const categories = menu?.categories.filter((c) => c.products.length > 0) ?? [];
  const current = categories.find((c) => c.id === activeCategory) ?? categories[0];

  if (step === 'review') {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-slate-50">
        {header}
        <div className="flex-1 overflow-auto p-6 max-w-3xl w-full mx-auto space-y-3">
          <button type="button" onClick={() => setStep('menu')} className="flex items-center gap-2 text-slate-600">
            <ArrowLeft className="h-5 w-5" /> {t('kiosk.backToMenu')}
          </button>
          {items.map((it) => (
            <div key={it.id} className="flex items-center gap-4 rounded-2xl bg-white shadow-card p-4">
              <div className="flex-1 min-w-0">
                <p className="text-lg font-semibold text-slate-900">{it.product.name}</p>
                {it.modifiers.length > 0 && (
                  <p className="text-sm text-slate-500">{it.modifiers.map((m) => m.displayName || m.name).join(', ')}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" aria-label="-" className="p-3 rounded-xl bg-slate-100" onClick={() => (it.quantity > 1 ? updateQty(it.id, it.quantity - 1) : removeItem(it.id))}>
                  {it.quantity > 1 ? <Minus className="h-5 w-5" /> : <Trash2 className="h-5 w-5" />}
                </button>
                <span className="w-8 text-center text-lg font-semibold">{it.quantity}</span>
                <button type="button" aria-label="+" className="p-3 rounded-xl bg-slate-100" onClick={() => updateQty(it.id, it.quantity + 1)}>
                  <Plus className="h-5 w-5" />
                </button>
              </div>
              <span className="w-28 text-right text-lg font-semibold tabular-nums">{formatCurrency(it.itemTotal, currency)}</span>
            </div>
          ))}
          {placeOrder.isError && <p className="text-red-600">{t('kiosk.orderFailed')}</p>}
        </div>
        <div className="border-t bg-white p-6 flex items-center justify-between gap-6">
          <span className="text-2xl font-bold tabular-nums">{formatCurrency(total, currency)}</span>
          <button
            type="button"
            disabled={items.length === 0 || placeOrder.isPending}
            onClick={() => placeOrder.mutate()}
            className="rounded-2xl px-10 py-5 text-xl font-semibold text-white disabled:opacity-50"
            style={{ background: primary }}
          >
            {t('kiosk.placeOrder')}
          </button>
        </div>
      </div>
    );
  }

  // step === 'menu'
  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50">
      {header}
      <div className="flex-1 min-h-0 flex">
        <nav className="w-48 md:w-60 shrink-0 overflow-auto border-r bg-white">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCategory(c.id)}
              className="block w-full text-left px-5 py-5 text-lg font-medium border-b"
              style={c.id === current?.id ? { background: primary, color: 'white' } : undefined}
            >
              {c.name}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-auto p-6 grid gap-4 grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 auto-rows-max">
          {current?.products.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelected(p)}
              className="flex flex-col rounded-2xl bg-white shadow-card overflow-hidden text-left active:scale-95 transition"
            >
              {menu?.settings.showImages && p.image && (
                <img src={menuImageUrl(p.image)!} alt="" className="h-36 w-full object-cover" />
              )}
              <div className="p-4">
                <p className="text-lg font-semibold text-slate-900">{p.name}</p>
                <p className="text-base font-bold mt-1" style={{ color: primary }}>
                  {formatCurrency(Number(p.price), currency)}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
      <div className="border-t bg-white p-5 flex items-center justify-between gap-6">
        <span className="text-xl font-semibold">
          {t('kiosk.itemsInCart', { count: items.reduce((s, i) => s + i.quantity, 0) })} · {formatCurrency(total, currency)}
        </span>
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => setStep('review')}
          className="rounded-2xl px-10 py-4 text-xl font-semibold text-white disabled:opacity-50"
          style={{ background: primary }}
        >
          {t('kiosk.reviewOrder')}
        </button>
      </div>
      <div style={themeStyle(buildMenuTheme({ primaryColor: primary }))}>
        <ProductDetailModalWithCart
          isOpen={!!selected}
          onClose={() => setSelected(null)}
          product={selected}
          showImages={!!menu?.settings.showImages}
          showDescription
          showPrices
          enableCustomerOrdering
          currency={currency}
        />
      </div>
    </div>
  );
}
