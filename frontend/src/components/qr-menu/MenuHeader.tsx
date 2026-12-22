import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Globe, Info } from 'lucide-react';
import { baseLang } from '../../features/qr-menu/menuTranslations';
import { menuImageUrl } from '../../features/qr-menu/imageUrl';

const iconButton =
  'flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold uppercase';

/** The restaurant's own front: name in full, logo, table, language. */
export const MenuHero: React.FC<{
  name: string;
  logoUrl?: string | null;
  tableNumber?: string;
  onLanguage: () => void;
  onInfo: () => void;
}> = ({ name, logoUrl, tableNumber, onLanguage, onInfo }) => {
  const { t, i18n } = useTranslation('common');
  const logo = menuImageUrl(logoUrl);
  return (
    <header
      className="bg-qr-primary text-qr-on-primary"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="mx-auto max-w-6xl px-4 pb-5 pt-3">
        <div className="flex items-center justify-between gap-2">
          {tableNumber ? (
            <p className="min-w-0 truncate rounded-full border border-current px-3.5 py-1.5 text-[15px] font-semibold">
              {t('qrMenu.tableN', { number: tableNumber })}
            </p>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onLanguage}
              aria-label={t('common.language', 'Language')}
              className={iconButton}
              style={{ backgroundColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
            >
              <Globe className="h-[18px] w-[18px]" aria-hidden="true" />
              {baseLang(i18n.language)}
            </button>
            <button
              type="button"
              onClick={onInfo}
              aria-label={t('qrMenu.restaurantInfo')}
              className={iconButton}
              style={{ backgroundColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
            >
              <Info className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-4">
          {logo && (
            <img
              src={logo}
              alt=""
              className="h-16 w-16 shrink-0 rounded-xl bg-white object-contain"
            />
          )}
          <h1 className="min-w-0 text-balance break-words text-[26px] font-bold leading-[1.15] tracking-[-0.01em] sm:text-3xl">
            <bdi>{name}</bdi>
          </h1>
        </div>
      </div>
    </header>
  );
};

/** Cart, orders and rewards: where you are and the way back. */
export const MenuSubHeader: React.FC<{ title: string; onBack: () => void }> = ({
  title,
  onBack,
}) => {
  const { t } = useTranslation('common');
  return (
    <header
      className="sticky top-0 z-30 border-b border-qr-line bg-qr-surface"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t('cart.backToMenu', 'Back to Menu')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="rtl-flip h-5 w-5" aria-hidden="true" />
        </button>
        <h1 className="truncate text-lg font-bold">{title}</h1>
      </div>
    </header>
  );
};
