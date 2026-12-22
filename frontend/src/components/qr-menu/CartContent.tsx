import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MessageSquareText, Plus, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import type { CartItem, Product } from '../../types';
import { formatCurrency } from '../../lib/utils';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';
import { productImage } from '../../features/qr-menu/dishInfo';
import { useCartStore } from '../../store/cartStore';
import QuantityStepper from './QuantityStepper';

interface CartContentProps {
  enableCustomerOrdering: boolean;
  currency: string;
  onSubmitOrder: () => void;
  onBrowseMenu: () => void;
  isSubmitting: boolean;
  // Review C4: order-level notes are OWNED by the page (controlled input) so
  // the submit handler can actually send them.
  specialNotes: string;
  onSpecialNotesChange: (notes: string) => void;
  /** Order-level fee added on top of the items (e.g. teslimat ücreti). */
  extraFee?: { label: string; amount: number } | null;
  /** Dishes offered under the order; empty = no shelf. */
  suggestions?: Product[];
  /** Something in the way of ordering, shown right above the button. */
  notice?: React.ReactNode;
  /** Delivery / pickup form. */
  children?: React.ReactNode;
}

/** Server limit on the order note. */
const NOTE_MAX = 500;

const comboPicks = (item: CartItem): string[] =>
  (item.comboSelections ?? []).flatMap((pick) => {
    const slot = item.product.comboGroups
      ?.find((g) => g.id === pick.groupId)
      ?.items.find((i) => i.componentProductId === pick.componentProductId);
    return slot?.name ? [slot.name] : [];
  });

const CartContent: React.FC<CartContentProps> = ({
  enableCustomerOrdering,
  currency,
  onSubmitOrder,
  onBrowseMenu,
  isSubmitting,
  specialNotes,
  onSpecialNotesChange,
  extraFee = null,
  suggestions = [],
  notice,
  children,
}) => {
  const { t } = useTranslation('common');
  const { items, updateItemQuantity, removeItem, addItem, getSubtotal } = useCartStore();
  const [noteOpen, setNoteOpen] = useState(!!specialNotes);

  const remove = (item: CartItem) => {
    removeItem(item.id);
    toast(t('cart.removed', { name: item.product.name }), {
      action: {
        label: t('cart.undo'),
        onClick: () =>
          addItem(item.product, item.quantity, item.modifiers, item.notes, item.comboSelections),
      },
    });
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <ShoppingBag className="h-10 w-10 text-qr-muted" aria-hidden="true" />
        <h2 className="mt-4 text-xl font-bold">{t('cart.empty', 'Your cart is empty')}</h2>
        <p className="mt-1 max-w-xs text-base leading-6 text-qr-muted">
          {t('cart.emptyDescription', 'Add some delicious items to get started')}
        </p>
        <button
          type="button"
          onClick={onBrowseMenu}
          className="mt-6 h-12 rounded-full bg-qr-primary px-8 font-semibold text-qr-on-primary"
        >
          {t('common.browseMenu', 'Browse Menu')}
        </button>
      </div>
    );
  }

  const count = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = getSubtotal();
  const fee = extraFee?.amount ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
      <p className="px-4 pb-2 pt-5 text-[15px] text-qr-muted">{t('cart.itemCount', { count })}</p>
      <ul className="divide-y divide-qr-line border-y border-qr-line bg-qr-surface">
        {items.map((item) => {
          const details = [
            ...comboPicks(item),
            ...item.modifiers.map((m) =>
              m.quantity > 1 ? `${m.quantity}× ${m.displayName}` : m.displayName,
            ),
          ];
          return (
            <li key={item.id} className="px-4 py-4">
              <h2 className="text-[17px] font-semibold leading-snug">
                <bdi>{item.product.name}</bdi>
              </h2>
              {details.length > 0 && (
                <p className="mt-0.5 text-[15px] leading-6 text-qr-muted">
                  <bdi>{details.join(', ')}</bdi>
                </p>
              )}
              {item.notes && (
                <p className="mt-0.5 break-words text-[15px] leading-6 text-qr-muted">
                  “<bdi>{item.notes}</bdi>”
                </p>
              )}
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="text-base font-semibold tabular-nums">
                  {formatCurrency(item.itemTotal, currency)}
                </p>
                <QuantityStepper
                  quantity={item.quantity}
                  name={item.product.name}
                  removable
                  onChange={(q) => (q <= 0 ? remove(item) : updateItemQuantity(item.id, q))}
                  className="w-32"
                />
              </div>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={onBrowseMenu}
        className="flex h-14 items-center gap-2 self-start px-4 font-semibold text-qr-accent"
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
        {t('cart.addMore')}
      </button>

      {suggestions.length > 0 && (
        <section aria-labelledby="cart-more" className="pb-5">
          <h2 id="cart-more" className="px-4 pb-3 text-lg font-bold">
            {t('cart.somethingMissing')}
          </h2>
          <ul className="flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 scrollbar-hide">
            {suggestions.map((product) => {
              const image = menuImageUrl(productImage(product));
              return (
                <li
                  key={product.id}
                  className="flex w-64 shrink-0 snap-start items-center gap-3 rounded-xl bg-qr-surface p-2.5 ring-1 ring-inset ring-qr-line"
                >
                  {image && (
                    <img src={image} alt="" loading="lazy" className="h-14 w-14 rounded-lg object-cover" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[15px] font-semibold leading-5">
                      <bdi>{product.name}</bdi>
                    </p>
                    <p className="text-sm tabular-nums text-qr-muted">
                      {formatCurrency(product.price, currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addItem(product, 1, [])}
                    aria-label={t('dish.add', { name: product.name })}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-qr-soft text-qr-accent"
                  >
                    <Plus className="h-5 w-5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* These panels keep their own white cards on every theme. */}
      {children && (
        <div className="pb-5" style={{ colorScheme: 'light' }}>
          {children}
        </div>
      )}

      <div className="px-4 pb-6">
        {noteOpen ? (
          <>
            <label htmlFor="order-note" className="text-sm font-semibold">
              {t('cart.specialNotes', 'Special Notes')}
            </label>
            <textarea
              id="order-note"
              value={specialNotes}
              onChange={(e) => onSpecialNotesChange(e.target.value)}
              maxLength={NOTE_MAX}
              rows={2}
              placeholder={t('cart.notesPlaceholder', 'Any special requests?')}
              className="mt-1.5 w-full resize-none rounded-xl border border-qr-line bg-qr-surface px-4 py-3 text-base outline-none placeholder:text-qr-muted focus:border-qr-accent"
            />
          </>
        ) : (
          <button
            type="button"
            onClick={() => setNoteOpen(true)}
            className="flex h-11 items-center gap-2 font-semibold text-qr-accent"
          >
            <MessageSquareText className="h-5 w-5" aria-hidden="true" />
            {t('cart.addNote')}
          </button>
        )}
      </div>

      {/* Sticky, not fixed: it takes its own room, so nothing hides under it
          however tall a language or a notice makes it. */}
      <div
        data-testid="cart-summary"
        className="sticky bottom-0 z-20 mt-auto space-y-3 border-t border-qr-line bg-qr-surface px-4 pt-3"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
      >
        {notice}
        <dl className="space-y-1 text-base">
          {fee > 0 && (
            <>
              <div className="flex justify-between gap-4 text-[15px] text-qr-muted">
                <dt>{t('cart.subtotal', 'Subtotal')}</dt>
                <dd className="tabular-nums">{formatCurrency(subtotal, currency)}</dd>
              </div>
              <div className="flex justify-between gap-4 text-[15px] text-qr-muted">
                <dt>{extraFee!.label}</dt>
                <dd className="tabular-nums">{formatCurrency(fee, currency)}</dd>
              </div>
            </>
          )}
          <div className="flex justify-between gap-4 text-lg font-bold">
            <dt>{t('cart.total', 'Total')}</dt>
            <dd className="tabular-nums">{formatCurrency(subtotal + fee, currency)}</dd>
          </div>
        </dl>
        {enableCustomerOrdering ? (
          <>
            <button
              type="button"
              onClick={onSubmitOrder}
              disabled={isSubmitting}
              className="flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-full bg-qr-primary px-6 text-[17px] font-semibold text-qr-on-primary disabled:opacity-70"
            >
              {isSubmitting && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
              {isSubmitting
                ? t('cart.submitting', 'Placing order...')
                : t('cart.placeOrder', 'Place Order')}
            </button>
            <p className="text-center text-sm leading-5 text-qr-muted">
              {t('cart.approvalNote', 'Your order will be sent to staff for approval')}
            </p>
          </>
        ) : (
          <p className="pb-1 text-center text-[15px] text-qr-muted">{t('qrMenu.viewOnlyMode')}</p>
        )}
      </div>
    </div>
  );
};

export default CartContent;
