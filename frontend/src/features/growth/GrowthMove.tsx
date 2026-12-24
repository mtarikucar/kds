import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AppWindow,
  ArrowRight,
  BellRing,
  Building2,
  CalendarCheck,
  Camera,
  Clock,
  Disc3,
  ListPlus,
  Monitor,
  QrCode,
  ShoppingBag,
  Stamp,
  Star,
  Truck,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import type { GrowthItem } from './growthItems';

export const ICONS: Record<string, LucideIcon> = {
  online: ShoppingBag,
  reviews: Star,
  photos: Camera,
  tableOrders: QrCode,
  combos: UtensilsCrossed,
  extras: ListPlus,
  happyHours: Clock,
  stamp: Stamp,
  winBack: BellRing,
  wheel: Disc3,
  app: AppWindow,
  reservations: CalendarCheck,
  platforms: Truck,
  kiosk: Monitor,
  branch: Building2,
};

/** Where this stands, in the restaurant's own numbers; null when there is nothing to say. */
export function useGrowthNote() {
  const { t, i18n } = useTranslation('grow');
  return (item: GrowthItem): string | null => {
    if (!item.note) return null;
    const { dow, ...values } = item.note.values ?? {};
    const day =
      dow === undefined
        ? undefined
        : // 4 January 1970 was a Sunday.
          new Intl.DateTimeFormat(i18n.language, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(1970, 0, 4 + dow)));
    return t(`now.${item.note.key}`, { ...values, day });
  };
}

/** One of the top suggestions: why now, what it does, and the button that starts it. */
export default function GrowthMove({ item }: { item: GrowthItem }) {
  const { t } = useTranslation('grow');
  const note = useGrowthNote()(item);
  const Icon = ICONS[item.id];
  return (
    <Link
      to={item.to}
      className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-4 transition-colors hover:border-primary-300 sm:p-5"
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <span className="mt-3 font-semibold text-slate-900">{t(`items.${item.id}.title`)}</span>
      {note && <span className="mt-1 text-sm font-medium text-slate-800">{note}</span>}
      <span className="mt-1 text-sm text-slate-600">{t(`items.${item.id}.why`)}</span>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold text-primary-700 group-hover:underline">
        {t(`items.${item.id}.act`)}
        <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
      </span>
    </Link>
  );
}
