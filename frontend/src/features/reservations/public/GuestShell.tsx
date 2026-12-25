import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Globe, MapPin, Phone } from 'lucide-react';
import { baseLang } from '../../qr-menu/menuTranslations';
import { buildMenuTheme, themeStyle, useMenuFont } from '../../qr-menu/theme';
import { menuImageUrl } from '../../qr-menu/imageUrl';
import LanguageSheet from '../../../components/qr-menu/LanguageSheet';
import { readablePhone } from './utils';
import type { PublicBranch, PublicReservationSettings } from '../publicReservationsApi';

/** Where a map app should take the guest. */
export function directionsUrl(branch: PublicBranch, restaurant: string): string | null {
  const target =
    branch.latitude != null && branch.longitude != null
      ? `${branch.latitude},${branch.longitude}`
      : branch.address && `${restaurant}, ${branch.address}`;
  return target
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}`
    : null;
}

/**
 * The page around every reservation screen a guest sees: the restaurant's own
 * colours, logo and name on one side, the work on the other. On a phone the
 * brand is a header; from `lg` up it is a full-height panel, and `aside` (the
 * booking as it takes shape) sits in it.
 */
export function GuestShell({
  settings,
  branch,
  headerLink,
  aside,
  openHours,
  children,
}: {
  settings?: PublicReservationSettings;
  branch?: PublicBranch;
  headerLink?: ReactNode;
  aside?: ReactNode;
  /** The picked day's hours, shown with the address. */
  openHours?: string;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation(['reservations', 'common']);
  const [languageOpen, setLanguageOpen] = useState(false);
  const restaurant = settings?.restaurant;
  useMenuFont(restaurant?.fontFamily);

  const name = restaurant?.name ?? '';
  useEffect(() => {
    if (name) document.title = `${name} · ${t('public.title')}`;
  }, [name, t]);

  const logo = menuImageUrl(restaurant?.logoUrl);
  const banner = menuImageUrl(settings?.bannerImageUrl);
  const directions = branch && directionsUrl(branch, name);

  return (
    <div
      className="min-h-screen min-h-dvh lg:grid lg:grid-cols-[minmax(340px,440px)_1fr]"
      style={themeStyle(buildMenuTheme(restaurant ?? {}), restaurant?.fontFamily)}
    >
      <header
        className="bg-qr-primary text-qr-on-primary lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="mx-auto flex h-full max-w-xl flex-col px-5 pb-5 pt-3 lg:px-10 lg:py-8">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <div className="min-w-0 text-[15px] font-medium">{headerLink}</div>
            <button
              type="button"
              onClick={() => setLanguageOpen(true)}
              aria-label={t('common:common.language', 'Language')}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold uppercase"
              style={{ backgroundColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
            >
              <Globe className="h-[18px] w-[18px]" aria-hidden="true" />
              {baseLang(i18n.language)}
            </button>
          </div>

          <div className="mt-4 flex items-center gap-4 lg:mt-8 lg:block">
            {logo && (
              <img
                src={logo}
                alt=""
                className="h-14 w-14 shrink-0 rounded-xl bg-white object-contain lg:mb-5 lg:h-20 lg:w-20"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-balance break-words text-2xl font-semibold leading-tight tracking-[-0.01em] lg:text-[34px]">
                <bdi>{name}</bdi>
              </h1>
              {settings?.bannerTitle && (
                <p className="mt-1 text-[15px] opacity-90 lg:text-lg">{settings.bannerTitle}</p>
              )}
            </div>
          </div>
          {settings?.bannerDescription && (
            <p className="mt-3 max-w-prose whitespace-pre-line text-[15px] leading-relaxed opacity-90">
              {settings.bannerDescription}
            </p>
          )}
          {banner && (
            <img
              src={banner}
              alt=""
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
              className="mt-5 aspect-[5/2] w-full rounded-2xl object-cover lg:aspect-[3/2]"
            />
          )}

          {aside && <div className="hidden lg:my-auto lg:block lg:py-10">{aside}</div>}

          {(directions || branch?.phone || openHours) && (
            <address
              className={`mt-3 flex flex-wrap gap-x-5 text-[15px] not-italic lg:flex-col lg:gap-1.5 ${aside ? '' : 'lg:mt-auto'}`}
            >
              {directions && (
                <a
                  href={directions}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start gap-2 py-1.5 underline-offset-4 hover:underline"
                >
                  <MapPin className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  {branch.address ?? t('public.directions')}
                </a>
              )}
              {openHours && (
                <span className="hidden items-center gap-2 py-1.5 lg:flex">
                  <Clock className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  {openHours}
                </span>
              )}
              {branch?.phone && (
                <a
                  href={`tel:${branch.phone.replace(/[^\d+]/g, '')}`}
                  className="flex items-center gap-2 py-1.5 underline-offset-4 hover:underline"
                >
                  <Phone className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <bdi dir="ltr">{readablePhone(branch.phone)}</bdi>
                </a>
              )}
            </address>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-5 pb-10 pt-6 lg:max-w-2xl lg:px-10 lg:py-12">
        {children}
      </main>
      <LanguageSheet isOpen={languageOpen} onClose={() => setLanguageOpen(false)} />
    </div>
  );
}

/** Loading, closed and broken links: nothing to book, said plainly. */
export function GuestNotice({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="py-10 lg:py-24">
      <h2 className="text-2xl font-semibold leading-tight">{title}</h2>
      {description && (
        <p className="mt-2 max-w-prose text-[17px] leading-relaxed text-qr-muted">{description}</p>
      )}
      {children}
    </div>
  );
}

export const mainButton =
  'flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-qr-primary px-6 text-[17px] font-semibold text-qr-on-primary transition-opacity disabled:opacity-40';
export const quietButton =
  'flex h-12 items-center justify-center gap-2 rounded-2xl border border-qr-line bg-qr-surface px-4 text-[15px] font-medium text-qr-ink';
export const fieldClass =
  'w-full rounded-xl border border-qr-line bg-qr-surface px-4 text-[17px] text-qr-ink placeholder:text-qr-muted focus:border-qr-accent focus:outline-none focus:ring-1 focus:ring-[var(--qr-accent)] aria-[invalid=true]:border-red-600';
