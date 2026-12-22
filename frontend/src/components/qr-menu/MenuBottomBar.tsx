import React from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, BookOpen, ClipboardList, ShoppingBag, type LucideIcon } from 'lucide-react';
import { cn, formatCurrency } from '../../lib/utils';

export type MenuPageName = 'menu' | 'cart' | 'orders' | 'loyalty';

/**
 * The one fixed thing on screen. Everything a guest does after reading lives
 * here within thumb reach, on a single row that fits a 320px phone.
 */
const MenuBottomBar: React.FC<{
  page: MenuPageName;
  showOrders: boolean;
  showService: boolean;
  itemCount: number;
  total: number;
  currency: string;
  showPrices: boolean;
  onMenu: () => void;
  onOrders: () => void;
  onService: () => void;
  onCart: () => void;
}> = ({
  page,
  showOrders,
  showService,
  itemCount,
  total,
  currency,
  showPrices,
  onMenu,
  onOrders,
  onService,
  onCart,
}) => {
  const { t } = useTranslation('common');
  const items: { key: string; Icon: LucideIcon; label: string; active?: boolean; onClick: () => void }[] = [
    { key: 'menu', Icon: BookOpen, label: t('qrMenu.navMenu'), active: page === 'menu', onClick: onMenu },
    ...(showOrders
      ? [
          {
            key: 'orders',
            Icon: ClipboardList,
            label: t('qrMenu.navOrders'),
            active: page === 'orders',
            onClick: onOrders,
          },
        ]
      : []),
    ...(showService
      ? [{ key: 'service', Icon: BellRing, label: t('qrMenu.navService'), onClick: onService }]
      : []),
  ];

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t border-qr-line bg-qr-surface"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="mx-auto flex h-16 max-w-3xl items-center gap-1 px-2">
        <nav aria-label={t('qrMenu.navigation')} className="flex min-w-0 flex-1 justify-around">
          {items.map(({ key, Icon, label, active, onClick }) => (
            <button
              key={key}
              type="button"
              onClick={onClick}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-14 min-w-[3.25rem] max-w-28 flex-1 flex-col items-center justify-center gap-0.5 text-[13px] leading-4',
                active ? 'font-semibold text-qr-accent' : 'text-qr-muted',
              )}
            >
              <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
              <span className="max-w-full truncate">{label}</span>
            </button>
          ))}
        </nav>
        {itemCount > 0 && (
          <button
            // A new key replays the little bump, so an add is felt even when
            // the number changes at the far end of the screen.
            key={itemCount}
            type="button"
            onClick={onCart}
            aria-label={t('cart.openWith', { count: itemCount })}
            className="flex h-12 shrink-0 animate-qr-pop items-center gap-2 rounded-full bg-qr-primary px-4 font-semibold text-qr-on-primary motion-reduce:animate-none"
          >
            <span className="relative">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              <span className="absolute -end-2 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-qr-on-primary px-1 text-[11px] font-bold leading-none text-qr-primary">
                {itemCount}
              </span>
            </span>
            <span className="ps-1 tabular-nums">
              {showPrices ? formatCurrency(total, currency) : t('cart.cart', 'Cart')}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

export default MenuBottomBar;
