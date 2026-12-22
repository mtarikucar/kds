import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react';
import {
  Product,
  ModifierGroup,
  Modifier,
  CartModifier,
  SelectionType,
  ComboGroup,
  ComboItem,
  ComboSelectionInput,
} from '../../types';
import { formatCurrency, cn } from '../../lib/utils';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';
import { useCartStore } from '../../store/cartStore';
import ProductImageGallery from '../../components/qr-menu/ProductImageGallery';
import BottomSheet from '../../components/qr-menu/BottomSheet';
import QuantityStepper from '../../components/qr-menu/QuantityStepper';
import DishFacts from '../../components/qr-menu/DishFacts';
import ModelViewerAR from '../../components/qr-menu/ModelViewerAR';

interface ProductDetailModalWithCartProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  showImages: boolean;
  showDescription: boolean;
  showPrices: boolean;
  enableCustomerOrdering: boolean;
  currency?: string;
}

/** Server limit on one line's note (CreateCustomerOrderDto). */
const NOTE_MAX = 500;

/** How many picks the server insists on (same rule as its own gate). */
const groupMinimum = (g: ModifierGroup) => {
  const min = g.minSelections ?? 0;
  return g.isRequired ? Math.max(1, min) : min;
};

const defaultCombo = (product: Product | null) =>
  new Map(
    (product?.comboGroups ?? []).map((g) => [
      g.id,
      g.items
        .filter((i) => i.isDefault)
        .map((i) => i.componentProductId)
        .slice(0, g.maxSelect),
    ]),
  );

/** One choice in a group: a full-width row with a radio or a checkbox. */
const OptionRow: React.FC<{
  single: boolean;
  checked: boolean;
  disabled?: boolean;
  label: string;
  extra?: string;
  onToggle: () => void;
}> = ({ single, checked, disabled, label, extra, onToggle }) => (
  <button
    type="button"
    role={single ? 'radio' : 'checkbox'}
    aria-checked={checked}
    disabled={disabled}
    onClick={onToggle}
    className="flex min-h-12 w-full items-center gap-3 py-2.5 text-start text-base disabled:opacity-40"
  >
    <span
      aria-hidden="true"
      className={cn(
        'flex h-6 w-6 shrink-0 items-center justify-center border-2',
        single ? 'rounded-full' : 'rounded-md',
        checked ? 'border-qr-accent bg-qr-accent text-qr-surface' : 'border-qr-muted',
      )}
    >
      {checked &&
        (single ? (
          <span className="h-2.5 w-2.5 rounded-full bg-qr-surface" />
        ) : (
          <Check className="h-4 w-4" strokeWidth={3} />
        ))}
    </span>
    <span className={cn('min-w-0 flex-1', checked && 'font-semibold')}>
      <bdi>{label}</bdi>
    </span>
    {extra && <bdi dir="ltr" className="shrink-0 tabular-nums text-qr-muted">
        {extra}
      </bdi>}
  </button>
);

const ProductDetailModalWithCart: React.FC<ProductDetailModalWithCartProps> = ({
  isOpen,
  onClose,
  product,
  showImages,
  showDescription,
  showPrices,
  enableCustomerOrdering,
  currency = 'TRY',
}) => {
  const { t } = useTranslation('common');
  const addItem = useCartStore((state) => state.addItem);

  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [selectedModifiers, setSelectedModifiers] = useState<Map<string, CartModifier[]>>(
    new Map(),
  );
  // Combo slot picks: groupId → chosen componentProductId[].
  const [comboSelections, setComboSelections] = useState<Map<string, string[]>>(() =>
    defaultCombo(product),
  );
  const [showMissing, setShowMissing] = useState(false);
  const [showAR, setShowAR] = useState(false);
  const groupRefs = useRef(new Map<string, HTMLElement>());

  // The dish name has scrolled out of the sheet.
  const [titleEl, titleRef] = useState<HTMLElement | null>(null);
  const [titleGone, setTitleGone] = useState(false);
  useEffect(() => {
    setTitleGone(false);
    if (!titleEl || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setTitleGone(!entry.isIntersecting && entry.boundingClientRect.top < window.innerHeight / 2),
    );
    observer.observe(titleEl);
    return () => observer.disconnect();
  }, [titleEl]);

  const isCombo = product?.productType === 'COMBO';

  // A fresh start per opening, NOT per product object: the menu refreshes
  // itself in the background and must not wipe half-made choices.
  const productId = product?.id;
  useEffect(() => {
    if (!isOpen) return;
    setQuantity(1);
    setNotes('');
    setSelectedModifiers(new Map());
    setComboSelections(defaultCombo(product));
    setShowMissing(false);
    setShowAR(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, productId]);

  /** Groups still short of a choice, in the order they appear. */
  const missing = useMemo(() => {
    if (!product) return [];
    const combo = isCombo
      ? (product.comboGroups ?? []).filter((g) => {
          const n = (comboSelections.get(g.id) ?? []).length;
          return n < g.minSelect || n > g.maxSelect;
        })
      : [];
    const mods = (product.modifierGroups ?? []).filter(
      (g) => (selectedModifiers.get(g.id) ?? []).length < groupMinimum(g),
    );
    return [...combo, ...mods].map((g) => g.id);
  }, [product, isCombo, comboSelections, selectedModifiers]);

  if (!product) return null;

  const productImages = product.images?.length
    ? product.images.map((img) => ({ url: img.url, alt: product.name }))
    : product.image
      ? [{ url: product.image, alt: product.name }]
      : [];
  const hasPhoto = showImages && productImages.length > 0;
  const canOrder = enableCustomerOrdering && !product.soldByWeight;

  const toggleModifier = (group: ModifierGroup, modifier: Modifier) => {
    const current = selectedModifiers.get(group.id) ?? [];
    const picked: CartModifier = {
      id: modifier.id,
      name: modifier.name,
      displayName: modifier.displayName,
      priceAdjustment: modifier.priceAdjustment,
      quantity: 1,
    };
    const isOn = current.some((m) => m.id === modifier.id);
    let next: CartModifier[];
    if (group.selectionType === SelectionType.SINGLE) {
      // A required single choice moves; it never empties.
      next = isOn ? (groupMinimum(group) > 0 ? current : []) : [picked];
    } else if (isOn) {
      next = current.filter((m) => m.id !== modifier.id);
    } else {
      if (group.maxSelections && current.length >= group.maxSelections) return;
      next = [...current, picked];
    }
    setSelectedModifiers(new Map(selectedModifiers).set(group.id, next));
  };

  const toggleCombo = (group: ComboGroup, item: ComboItem) => {
    const current = comboSelections.get(group.id) ?? [];
    const id = item.componentProductId;
    const isOn = current.includes(id);
    let next: string[];
    if (group.maxSelect === 1) next = isOn && group.minSelect === 0 ? [] : [id];
    else if (isOn) next = current.filter((x) => x !== id);
    else if (current.length < group.maxSelect) next = [...current, id];
    else return;
    setComboSelections(new Map(comboSelections).set(group.id, next));
  };

  // Per-unit combo price = effective combo base + Σ chosen slot priceDelta*qty.
  // Number(): prices are typed `number` but may arrive as Prisma-Decimal
  // strings, and `total += "5"` concatenates.
  const basePrice = (): number => {
    let total = Number(product.price);
    if (!isCombo) return total;
    (product.comboGroups ?? []).forEach((g) => {
      (comboSelections.get(g.id) ?? []).forEach((cid) => {
        const it = g.items.find((i) => i.componentProductId === cid);
        if (it) total += Number(it.priceDelta) * (it.quantity ?? 1);
      });
    });
    return total;
  };
  const allModifiers = [...selectedModifiers.values()].flat();
  const total =
    (basePrice() +
      allModifiers.reduce((sum, m) => sum + Number(m.priceAdjustment) * m.quantity, 0)) *
    quantity;

  const handleAdd = () => {
    if (missing.length > 0) {
      // Say what is missing and take the guest there; a grey button says nothing.
      setShowMissing(true);
      const target = groupRefs.current.get(missing[0]);
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      target?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      return;
    }

    // For a COMBO the selections array is passed EVEN WHEN EMPTY (Review C2):
    // collapsing it to undefined made the server fall back to the combo
    // defaults and CHARGE a deselected one. The product copy carries the price
    // with the chosen slot deltas folded in, so the cart's math stays shared.
    let comboSel: ComboSelectionInput[] | undefined;
    if (isCombo) {
      comboSel = (product.comboGroups ?? []).flatMap((g) =>
        (comboSelections.get(g.id) ?? []).map((componentProductId) => ({
          groupId: g.id,
          componentProductId,
        })),
      );
    }
    addItem(
      isCombo ? { ...product, price: basePrice() } : product,
      quantity,
      allModifiers,
      notes.trim() || undefined,
      comboSel,
    );
    onClose();
  };

  const signed = (amount: number | string | null | undefined) => {
    const n = Number(amount ?? 0);
    if (!n || !showPrices) return undefined;
    return `${n > 0 ? '+' : '−'}${formatCurrency(Math.abs(n), currency)}`;
  };

  const groupHint = (min: number, max: number | undefined) => {
    if (max === 1) return t('qrMenu.selectOne', 'Select one');
    if (max && min === max) return t('qrMenu.selectExactly', { count: max });
    if (max) return t('qrMenu.selectUpTo', { max });
    return t('qrMenu.selectMultiple', 'Select multiple');
  };

  const renderGroup = (
    id: string,
    name: string,
    min: number,
    max: number | undefined,
    rows: React.ReactNode,
  ) => {
    const isMissing = missing.includes(id);
    const flagged = showMissing && isMissing;
    return (
      <section
        key={id}
        ref={(el) => {
          if (el) groupRefs.current.set(id, el);
          else groupRefs.current.delete(id);
        }}
        role={max === 1 ? 'radiogroup' : 'group'}
        aria-label={name}
        className={cn(
          'rounded-xl border px-4 pb-1 pt-3',
          flagged ? 'border-2 border-qr-ink' : 'border-qr-line',
        )}
      >
        <div className="flex items-start justify-between gap-3 pb-1">
          <div className="min-w-0">
            <h3 className="text-base font-bold">
              <bdi>{name}</bdi>
            </h3>
            <p className={cn('text-sm', flagged ? 'font-semibold text-qr-ink' : 'text-qr-muted')}>
              {groupHint(min, max)}
            </p>
          </div>
          {min > 0 &&
            (isMissing ? (
              <span className="shrink-0 rounded-full bg-qr-ink px-2.5 py-1 text-[13px] font-semibold text-qr-surface">
                {t('qrMenu.required', 'Required')}
              </span>
            ) : (
              <Check className="h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            ))}
        </div>
        <div className="divide-y divide-qr-line">{rows}</div>
      </section>
    );
  };

  const footer = canOrder ? (
    <div>
      {showMissing && missing.length > 0 && (
        <p role="alert" className="pb-2 text-center text-[15px] font-semibold">
          {t('qrMenu.requiredModifiers', 'Please select required options')}
        </p>
      )}
      <div className="flex items-center gap-3">
        <QuantityStepper
          quantity={quantity}
          onChange={setQuantity}
          name={t('qrMenu.quantity', 'Quantity')}
          className="shrink-0"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="flex min-h-[3.25rem] min-w-0 flex-1 flex-wrap items-center justify-center gap-x-2 rounded-full bg-qr-primary px-4 py-1.5 text-base font-semibold leading-tight text-qr-on-primary active:scale-[0.99]"
        >
          <span>{t('qrMenu.addToCart', 'Add to Cart')}</span>
          {showPrices && (
            <span className="whitespace-nowrap tabular-nums">
              {formatCurrency(total, currency)}
            </span>
          )}
        </button>
      </div>
    </div>
  ) : undefined;

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} label={product.name} footer={footer}>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('app.close', 'Close')}
        className={cn(
          'absolute end-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-qr-line bg-qr-surface text-qr-ink',
          titleGone ? 'top-[30px] sm:top-1.5' : hasPhoto ? 'top-9 sm:top-3' : 'top-5 sm:top-3',
        )}
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>

      {/* Scrolled into the options: keep the dish named, and give the close
          button ground of its own instead of the prices underneath it. */}
      {titleGone && (
        <p
          aria-hidden="true"
          className="absolute inset-x-0 top-6 z-10 flex h-14 items-center border-b border-qr-line bg-qr-surface pe-16 ps-5 text-lg font-bold sm:top-0"
        >
          <span className="truncate"><bdi>{product.name}</bdi></span>
        </p>
      )}

      {hasPhoto && (
        // max-h caps the photo: on a short landscape window it alone was
        // taller than the sheet, so the name and the button fell off screen.
        <div className="relative aspect-[4/3] max-h-[42vh] w-full bg-qr-soft">
          <ProductImageGallery images={productImages} className="h-full" />
        </div>
      )}

      <div className="space-y-5 p-5">
        <div>
          <h2 ref={titleRef} className={cn('text-2xl font-bold leading-tight', !hasPhoto && 'pe-12')}>
            <bdi>{product.name}</bdi>
          </h2>
          {showPrices && (
            <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-xl font-semibold tabular-nums">
              {isCombo && (
                <span className="text-[15px] font-normal text-qr-muted">
                  {t('qrMenu.startingFrom', 'from')}
                </span>
              )}
              <span>
                {formatCurrency(product.price, currency)}
                {product.soldByWeight && (
                  <span className="text-base font-normal text-qr-muted"> / {t('dish.kg')}</span>
                )}
              </span>
              {product.campaignActive && product.listPrice != null && (
                <s className="text-base font-normal text-qr-muted">
                  {formatCurrency(product.listPrice, currency)}
                </s>
              )}
              {product.campaignActive && (
                <span className="rounded-full bg-qr-primary px-2.5 py-0.5 text-[13px] text-qr-on-primary">
                  {product.campaignLabel || t('qrMenu.campaign', 'Campaign')}
                </span>
              )}
            </p>
          )}
          {showDescription && product.description && (
            <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-qr-muted">
              <bdi>{product.description}</bdi>
            </p>
          )}
        </div>

        {isCombo &&
          product.comboGroups?.map((group) =>
            renderGroup(
              group.id,
              group.displayName || group.name,
              group.minSelect,
              group.maxSelect,
              group.items.map((item) => {
                const picks = comboSelections.get(group.id) ?? [];
                const checked = picks.includes(item.componentProductId);
                return (
                  <OptionRow
                    key={item.id}
                    single={group.maxSelect === 1}
                    checked={checked}
                    disabled={!checked && group.maxSelect > 1 && picks.length >= group.maxSelect}
                    label={`${item.quantity > 1 ? `${item.quantity}× ` : ''}${item.name ?? ''}`}
                    extra={signed(Number(item.priceDelta) * (item.quantity ?? 1))}
                    onToggle={() => toggleCombo(group, item)}
                  />
                );
              }),
            ),
          )}

        {product.modifierGroups?.map((group) => {
          const single = group.selectionType === SelectionType.SINGLE;
          const max = single ? 1 : group.maxSelections || undefined;
          const picks = selectedModifiers.get(group.id) ?? [];
          return renderGroup(
            group.id,
            group.displayName,
            groupMinimum(group),
            max,
            group.modifiers.map((modifier) => {
              const checked = picks.some((m) => m.id === modifier.id);
              return (
                <OptionRow
                  key={modifier.id}
                  single={single}
                  checked={checked}
                  disabled={!checked && !single && !!max && picks.length >= max}
                  label={modifier.displayName}
                  extra={signed(modifier.priceAdjustment)}
                  onToggle={() => toggleModifier(group, modifier)}
                />
              );
            }),
          );
        })}

        <DishFacts product={product} />

        {product.model3dUrl &&
          (showAR ? (
            <div className="relative h-80 overflow-hidden rounded-xl bg-qr-soft">
              <ModelViewerAR
                glbUrl={product.model3dUrl}
                usdzUrl={product.model3dUsdzUrl}
                poster={menuImageUrl(productImages[0]?.url)}
                alt={product.name}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowAR(true)}
              className="h-12 w-full rounded-full border border-qr-line font-semibold text-qr-accent"
            >
              {t('qrMenu.arView')}
            </button>
          ))}

        {/* İçindekiler videosu: the guest starts it; no surprise data or sound. */}
        {product.videoUrl && (
          <video
            src={product.videoUrl}
            controls
            playsInline
            loop
            muted
            preload="none"
            className="w-full rounded-xl bg-black"
          />
        )}

        {canOrder ? (
          <div>
            <label htmlFor="dish-note" className="text-sm font-semibold">
              {t('qrMenu.specialInstructions', 'Special Instructions')}
            </label>
            <textarea
              id="dish-note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={NOTE_MAX}
              placeholder={t('qrMenu.notesPlaceholder', 'E.g., No onions, extra sauce...')}
              className="mt-1.5 w-full resize-none rounded-xl border border-qr-line bg-transparent px-4 py-3 text-base outline-none placeholder:text-qr-muted focus:border-qr-accent"
              rows={2}
            />
          </div>
        ) : (
          <p className="rounded-xl bg-qr-soft px-4 py-3 text-[15px] leading-6">
            {product.soldByWeight
              ? t('qrMenu.soldByWeight')
              : t('qrMenu.viewOnlyMode', 'Menu viewing only - please order with staff assistance')}
          </p>
        )}
      </div>
    </BottomSheet>
  );
};

export default ProductDetailModalWithCart;
