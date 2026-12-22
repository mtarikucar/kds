import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2, Plus, Minus, ArrowRightLeft, ShoppingCart, Combine, Split, Users, ChevronDown, SlidersHorizontal, Hourglass, Flame, Gift } from 'lucide-react';
import { Product, ComboSelectionInput } from '../../types';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { calculateItemTotal, calculateSubtotal, getCartLineId } from '../../pages/pos/posCart';
import type { SelectedModifier } from './ProductOptionsModal';

interface CartItem extends Product {
  quantity: number;
  notes?: string;
  modifiers?: SelectedModifier[];
  comboSelections?: ComboSelectionInput[];
  comboNames?: string[];
  lineId?: string;
  held?: boolean;
  course?: number;
  complimentary?: boolean;
  weightGrams?: number;
}

interface OrderCartProps {
  items: CartItem[];
  discount: number;
  /** Kuver / servis ücreti preview (dine-in). */
  charges?: { cover: number; service: number };
  guestCount?: number | null;
  showGuestCount?: boolean;
  onUpdateGuestCount?: (n: number | null) => void;
  customerName: string;
  orderNotes: string;
  // Line ops address a LINE (product + modifiers + combo picks), not a bare
  // product id — same-product lines with different modifiers must stay
  // independently adjustable/removable.
  onUpdateQuantity: (lineId: string, quantity: number) => void;
  onRemoveItem: (lineId: string) => void;
  onUpdateDiscount: (discount: number) => void;
  onUpdateCustomerName: (name: string) => void;
  onUpdateOrderNotes: (notes: string) => void;
  onClearCart: () => void;
  onCheckout: () => void;
  onCreateOrder: () => void;
  onTransferTable?: () => void;
  onMergeTables?: () => void;
  onSplitBill?: () => void;
  onProgressivePay?: () => void;
  isCheckingOut?: boolean;
  isTwoStepCheckout?: boolean;
  hasActiveOrder?: boolean;
  hasSelectedTable?: boolean;
  canProceedToPayment?: boolean;
  paymentBlockedReason?: string | null;
  // deep-review FH2: true when the cart/discount/notes diverged from the saved
  // order. Disables "Proceed to Payment" so the cashier is steered to "Update
  // Order" first — otherwise two-step checkout would charge the stale server
  // amount and drop the newly added items from the bill/kitchen.
  cartDirty?: boolean;
  /** Already collected on this bill, and what is still owed. */
  paidAmount?: number;
  amountDue?: number;
  /** Cancel the whole saved bill. */
  onCancelBill?: () => void;
  // Marş / bekletme. onToggleHold holds/releases a line; onCycleCourse steps
  // a held line's course (2 → 3 → … → 5 → 2). onFireHeld sends the saved
  // order's held lines to the kitchen; heldCount is how many are waiting.
  onToggleHold?: (lineId: string) => void;
  // İkram: give the line free (server enforces permission / manager PIN).
  onToggleComp?: (lineId: string) => void;
  onCycleCourse?: (lineId: string) => void;
  onFireHeld?: () => void;
  heldCount?: number;
  isFiring?: boolean;
  /** Rendered above the cart lines (e.g. paket servis customer details). */
  topSlot?: ReactNode;
}

const OrderCart = ({
  items,
  discount,
  charges,
  guestCount,
  showGuestCount,
  onUpdateGuestCount,
  customerName,
  orderNotes,
  onUpdateQuantity,
  onRemoveItem,
  onUpdateDiscount,
  onUpdateCustomerName,
  onUpdateOrderNotes,
  onClearCart,
  onCheckout,
  onCreateOrder,
  onTransferTable,
  onMergeTables,
  onSplitBill,
  onProgressivePay,
  isCheckingOut = false,
  isTwoStepCheckout = false,
  hasActiveOrder = false,
  hasSelectedTable = false,
  canProceedToPayment = true,
  paymentBlockedReason = null,
  cartDirty = false,
  paidAmount = 0,
  amountDue,
  onCancelBill,
  onToggleHold,
  onToggleComp,
  onCycleCourse,
  onFireHeld,
  heldCount = 0,
  isFiring = false,
  topSlot,
}: OrderCartProps) => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  // Subtotal via the shared, tested money-math helper so modifier prices are
  // included (the old inline `price * quantity` silently dropped them).
  const subtotal = calculateSubtotal(items);
  const cover = charges?.cover ?? 0;
  const service = charges?.service ?? 0;
  const total = subtotal - discount + cover + service;

  // Nothing left to pay (all ikram, full discount): the bill is just closed.
  const payLabel =
    amountDue === 0 ? t('bills.close') : t(isTwoStepCheckout ? 'proceedToPayment' : 'checkout');

  // Optional customer-name / notes / discount inputs are collapsed behind a
  // disclosure so the fast path (add → pay) stays unobstructed. Auto-open it
  // when any detail already has a value so a loaded order doesn't hide them.
  const hasDetails = !!customerName || !!orderNotes || discount > 0;
  const [showDetails, setShowDetails] = useState(false);
  const detailsOpen = showDetails || hasDetails;
  const detailsRef = useRef<HTMLDivElement>(null);
  const toggleDetails = () => {
    setShowDetails((v) => !v);
    // Bring the fields into view once they exist (jsdom has no scrollIntoView).
    if (!detailsOpen) {
      requestAnimationFrame(() => detailsRef.current?.scrollIntoView?.({ block: 'start' }));
    }
  };

  return (
    <Card className="h-full flex flex-col overflow-hidden">
      <CardHeader className="flex-shrink-0 px-4 py-3 flex flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-slate-100">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShoppingCart className="h-5 w-5 text-slate-500" />
          {t('currentOrder')}
        </CardTitle>
        {(hasActiveOrder ? cartDirty : items.length > 0) && (
          <Button variant="ghost" size="sm" onClick={onClearCart} className="px-2 text-xs text-slate-500 hover:text-red-600">
            {hasActiveOrder ? t('bills.revert') : t('clearAll')}
          </Button>
        )}
        {hasActiveOrder && !cartDirty && onCancelBill && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onCancelBill}
            disabled={isCheckingOut}
            className="px-2 text-xs text-slate-500 hover:text-red-600"
            data-testid="cancel-bill"
          >
            {t('bills.cancel')}
          </Button>
        )}
        <div className="flex w-full flex-wrap items-center -mx-1 gap-x-0 [&>button]:min-w-0 [&>button]:px-1 [&>button]:gap-1 empty:hidden">
          {/* Table Actions */}
          {hasSelectedTable && onMergeTables && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onMergeTables}
              title={t('tableMerge.mergeButton')}
              className="text-slate-500 hover:text-indigo-600"
            >
              <Combine className="h-4 w-4" />
            </Button>
          )}
          {hasActiveOrder && hasSelectedTable && onSplitBill && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onSplitBill}
              title={t('billSplit.splitButton')}
              // Label alongside the icon so a waiter on a tablet (where
              // title tooltips don't trigger on touch) can tell the
              // split-bill and pay-by-customer buttons apart.
              className="text-slate-500 hover:text-emerald-600 gap-1.5"
            >
              <Split className="h-4 w-4" />
              <span className="hidden sm:inline text-xs font-medium">
                {t('billSplit.splitButton')}
              </span>
            </Button>
          )}
          {hasActiveOrder && hasSelectedTable && onProgressivePay && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onProgressivePay}
              title={t('progressive.buttonTitle')}
              className="text-slate-500 hover:text-indigo-600 gap-1.5"
            >
              <Users className="h-4 w-4" />
              <span className="hidden sm:inline text-xs font-medium">
                {t('progressive.buttonTitle')}
              </span>
            </Button>
          )}
          {hasActiveOrder && onFireHeld && heldCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onFireHeld}
              disabled={isFiring || cartDirty}
              title={cartDirty ? t('hold.saveFirst') : t('hold.fireButton')}
              className="text-amber-700 hover:text-orange-600 gap-1.5"
              data-testid="fire-held"
            >
              <Flame className="h-4 w-4" />
              <span className="text-xs font-medium">
                {t('hold.fireButton')} ({heldCount})
              </span>
            </Button>
          )}
          {hasActiveOrder && hasSelectedTable && onTransferTable && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onTransferTable}
              title={t('transfer.buttonTitle')}
              className="text-slate-500 hover:text-slate-700"
            >
              <ArrowRightLeft className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col p-0 min-h-0 overflow-hidden">
        {topSlot && <div className="flex-shrink-0 border-b border-slate-100 p-3">{topSlot}</div>}
        {items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-6">
            <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-4">
              <ShoppingCart className="h-8 w-8 text-slate-300" />
            </div>
            <p className="text-sm">{t('noItemsInCart')}</p>
          </div>
        ) : (
          <>
            {/* Items and details share one scroll area, so opening the details
                on a short till screen never squeezes the items out of sight. */}
            <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="p-4 space-y-2">
              {items.map((item) => {
                const lineId = getCartLineId(item);
                const lineModifiers = item.modifiers ?? [];
                const lineTotal = item.complimentary
                  ? 0
                  : calculateItemTotal(Number(item.price), lineModifiers, item.quantity);
                const isCombo = !!item.comboSelections && item.comboSelections.length > 0;
                return (
                <div
                  key={lineId}
                  className={
                    item.held
                      ? 'flex flex-wrap items-center justify-between gap-y-2 p-3 bg-amber-50/80 rounded-xl border border-amber-200'
                      : 'flex flex-wrap items-center justify-between gap-y-2 p-3 bg-slate-50/80 rounded-xl border border-slate-100'
                  }
                >
                  <div className="flex-1 min-w-[9rem]">
                    <h4 className="font-medium text-sm text-slate-900 break-words">{item.name}</h4>
                    {item.complimentary && (
                      <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <Gift className="h-3 w-3" />
                        {t('orderControls.compOn')}
                      </span>
                    )}
                    {item.held && (
                      <button
                        type="button"
                        onClick={() => onCycleCourse?.(lineId)}
                        disabled={!onCycleCourse}
                        className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800"
                        title={t('hold.courseHint')}
                      >
                        <Hourglass className="h-3 w-3" />
                        {item.course
                          ? t('hold.courseLabel', { course: item.course })
                          : t('hold.heldLabel')}
                      </button>
                    )}
                    {/* Combo components as sub-text (resolved from the product's
                        combo slots + the line's chosen selections). */}
                    {isCombo && (
                      <p className="text-xs text-slate-500 break-words mt-0.5">
                        {(
                          item.comboNames ??
                          (item.comboSelections ?? []).map((sel) => {
                            for (const g of item.comboGroups ?? []) {
                              const it = g.items.find(
                                (i) => i.componentProductId === sel.componentProductId,
                              );
                              if (it) return it.name || '';
                            }
                            return '';
                          })
                        )
                          .filter(Boolean)
                          .join(' + ')}
                      </p>
                    )}
                    {/* Selected modifiers as sub-text */}
                    {lineModifiers.length > 0 && (
                      <p className="text-xs text-slate-500 break-words mt-0.5">
                        {lineModifiers
                          .map((m) =>
                            m.quantity > 1 ? `${m.name} ×${m.quantity}` : m.name,
                          )
                          .join(', ')}
                      </p>
                    )}
                    {item.weightGrams ? (
                      <p className="text-xs text-slate-500 mt-0.5">
                        {(item.weightGrams / 1000).toFixed(3).replace('.', ',')} kg
                      </p>
                    ) : null}
                    <p className="text-sm text-slate-500 mt-0.5">
                      {formatPrice(item.price)} × {item.quantity}
                      {/* Line extended total (incl. modifiers) */}
                      <span className="text-slate-700 font-medium"> = {formatPrice(lineTotal)}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    <div className="flex items-center gap-1 bg-white rounded-lg border border-slate-200 p-0.5">
                      <button
                        type="button"
                        aria-label={`${t('menu.decrease')}: ${item.name}`}
                        onClick={() => onUpdateQuantity(lineId, Math.max(1, item.quantity - 1))}
                        className="p-1.5 rounded-md hover:bg-slate-100 transition-colors text-slate-600"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-8 text-center font-medium text-sm text-slate-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`${t('menu.increase')}: ${item.name}`}
                        onClick={() => onUpdateQuantity(lineId, item.quantity + 1)}
                        className="p-1.5 rounded-md hover:bg-slate-100 transition-colors text-slate-600"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {onToggleComp && !isCombo && (
                      <button
                        type="button"
                        onClick={() => onToggleComp(lineId)}
                        aria-pressed={!!item.complimentary}
                        title={t('orderControls.compToggle')}
                        aria-label={t('orderControls.compToggle')}
                        className={
                          item.complimentary
                            ? 'p-1.5 rounded-lg text-emerald-700 bg-emerald-100 hover:bg-emerald-200 transition-all'
                            : 'p-1.5 rounded-lg text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 transition-all'
                        }
                      >
                        <Gift className="h-4 w-4" />
                      </button>
                    )}

                    {onToggleHold && (
                      <button
                        type="button"
                        onClick={() => onToggleHold(lineId)}
                        aria-pressed={!!item.held}
                        title={item.held ? t('hold.release') : t('hold.hold')}
                        aria-label={item.held ? t('hold.release') : t('hold.hold')}
                        className={
                          item.held
                            ? 'p-1.5 rounded-lg text-amber-700 bg-amber-100 hover:bg-amber-200 transition-all'
                            : 'p-1.5 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-all'
                        }
                      >
                        <Hourglass className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`${t('removeItem')}: ${item.name}`}
                      onClick={() => onRemoveItem(lineId)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-all"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                );
              })}
            </div>

            {/* Optional details — collapsed behind a disclosure so the fast
                path (add → pay) is unobstructed. */}
            <div
              ref={detailsRef}
              className={`px-4 pt-3 border-t border-slate-100 bg-slate-50 ${
                detailsOpen ? '' : 'sticky bottom-0'
              }`}
            >
              <button
                type="button"
                onClick={toggleDetails}
                aria-expanded={detailsOpen}
                className="w-full flex items-center justify-between gap-2 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4" />
                  {t('addDetails', 'Detay ekle')}
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${detailsOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {detailsOpen && (
                <div className="space-y-4 pb-3 pt-1">
                  <Input
                    label={t('customerNameLabel')}
                    type="text"
                    placeholder={t('customerNamePlaceholder')}
                    value={customerName}
                    onChange={(e) => onUpdateCustomerName(e.target.value)}
                  />

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">
                      {t('orderNotesLabel')}
                    </label>
                    <textarea
                      className="w-full px-3.5 py-2.5 border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 transition-all text-sm resize-none shadow-sm"
                      placeholder={t('orderNotesPlaceholder')}
                      rows={2}
                      value={orderNotes}
                      onChange={(e) => onUpdateOrderNotes(e.target.value)}
                    />
                  </div>

                  <Input
                    label={t('discount')}
                    type="number"
                    min="0"
                    max={subtotal}
                    step="0.01"
                    value={discount}
                    // `min`/`max` HTML attributes are advisory only and not
                    // enforced by mobile keyboards — a user typing `-50` would
                    // sail through. Clamp on every keystroke so the discount
                    // can never go negative (creating a surcharge / negative
                    // payment downstream) or exceed the subtotal.
                    onChange={(e) => {
                      const raw = parseFloat(e.target.value) || 0;
                      onUpdateDiscount(Math.max(0, Math.min(raw, subtotal)));
                    }}
                  />
                </div>
              )}
            </div>
            </div>

            {/* STICKY CHECKOUT FOOTER — total + primary CTA always visible. */}
            <div className="flex-shrink-0 sticky bottom-0 p-4 space-y-3 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-2px_8px_rgba(15,23,42,0.04)]">
              {showGuestCount && onUpdateGuestCount && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">{t('charges.guests', 'Kişi sayısı')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={t('charges.guestsLess', 'Kişi azalt')}
                      className="h-8 w-8 rounded-lg border border-slate-200 text-slate-700 disabled:opacity-40"
                      disabled={!guestCount}
                      onClick={() => onUpdateGuestCount(guestCount && guestCount > 1 ? guestCount - 1 : null)}
                    >
                      −
                    </button>
                    <span className="w-6 text-center font-semibold tabular-nums" data-testid="guest-count">
                      {guestCount ?? 0}
                    </span>
                    <button
                      type="button"
                      aria-label={t('charges.guestsMore', 'Kişi artır')}
                      className="h-8 w-8 rounded-lg border border-slate-200 text-slate-700"
                      onClick={() => onUpdateGuestCount(Math.min(500, (guestCount ?? 0) + 1))}
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {(discount > 0 || cover > 0 || service > 0) && (
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">{t('subtotal')}:</span>
                  <span className="font-medium text-slate-900">{formatPrice(subtotal)}</span>
                </div>
              )}
              {discount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">{t('discount')}:</span>
                  <span className="font-medium text-slate-900">−{formatPrice(discount)}</span>
                </div>
              )}
              {cover > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">{t('charges.cover', 'Kuver')} ({guestCount ?? 0}):</span>
                  <span className="font-medium text-slate-900">{formatPrice(cover)}</span>
                </div>
              )}
              {service > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">{t('charges.service', 'Servis ücreti')}:</span>
                  <span className="font-medium text-slate-900">{formatPrice(service)}</span>
                </div>
              )}

              {/* TOTAL — the single most important number on the screen, so
                  it's the largest/boldest element in the footer. */}
              <div className="flex items-end justify-between">
                <span className="text-sm font-medium text-slate-500">{t('total')}</span>
                <span className="text-3xl font-extrabold text-primary-600 tabular-nums leading-none">
                  {formatPrice(total)}
                </span>
              </div>

              {paidAmount > 0 && amountDue !== undefined && (
                <div className="flex items-center justify-between text-sm" data-testid="bill-due">
                  <span className="text-emerald-700">
                    {t('billSplit.paid')}: {formatPrice(paidAmount)}
                  </span>
                  <span className="font-semibold text-amber-700">
                    {t('billSplit.remaining')}: {formatPrice(amountDue)}
                  </span>
                </div>
              )}

              {/* Conditional button rendering based on checkout mode */}
              {isTwoStepCheckout ? (
                <div className="space-y-2">
                  {/* Create Order button */}
                  <Button
                    variant="secondary"
                    className="w-full"
                    size="lg"
                    onClick={onCreateOrder}
                    isLoading={isCheckingOut}
                    disabled={hasActiveOrder && items.length === 0}
                  >
                    {hasActiveOrder ? t('updateOrder') : t('createOrder')}
                  </Button>

                  {/* Payment button - uses canProceedToPayment for eligibility.
                      deep-review FH2: also blocked while the cart diverged from
                      the saved order, so we never charge the stale amount.
                      Tall (h-14) primary tap target — the page's main action. */}
                  <Button
                    variant="primary"
                    className="w-full h-14 text-base font-semibold"
                    size="lg"
                    onClick={onCheckout}
                    disabled={!hasActiveOrder || !canProceedToPayment || cartDirty}
                  >
                    {payLabel}
                  </Button>

                  {/* deep-review FH2: steer the cashier to re-sync first. */}
                  {hasActiveOrder && canProceedToPayment && cartDirty && (
                    <p className="text-sm text-amber-600 text-center">
                      {t('updateOrderBeforePayment', 'Önce siparişi güncelleyin')}
                    </p>
                  )}

                  {/* Show blocked reason when payment not allowed */}
                  {hasActiveOrder && !canProceedToPayment && paymentBlockedReason && (
                    <p className="text-sm text-amber-600 text-center">
                      {t(paymentBlockedReason)}
                    </p>
                  )}
                </div>
              ) : (
                /* Single-step checkout button — tall primary tap target. */
                <div className="space-y-2">
                <Button
                  variant="primary"
                  className="w-full h-14 text-base font-semibold"
                  size="lg"
                  onClick={onCheckout}
                  isLoading={isCheckingOut}
                >
                  {payLabel}
                </Button>
                {hasActiveOrder && cartDirty && (
                  <Button
                    variant="secondary"
                    className="w-full"
                    size="lg"
                    onClick={onCreateOrder}
                    disabled={isCheckingOut}
                  >
                    {t('updateOrder')}
                  </Button>
                )}
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default OrderCart;
