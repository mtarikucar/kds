import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, MapPin } from 'lucide-react';
import type { GuestReservation, PublicBranch } from '../publicReservationsApi';
import { calendarFile, downloadCalendarFile } from './calendarFile';
import { formatDay } from './days';
import { directionsUrl, quietButton } from './GuestShell';
import { formatTime } from './utils';

/**
 * A booking as the guest keeps it: when, how many, whose name, which number.
 * The confirmation and the lookup page show the same one.
 */
export function Ticket({
  reservation: r,
  restaurant,
  branch,
  children,
}: {
  reservation: GuestReservation;
  restaurant: string;
  branch?: PublicBranch;
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation('reservations');
  const upcoming = r.status === 'PENDING' || r.status === 'CONFIRMED';
  const directions = branch && directionsUrl(branch, restaurant);
  const rows: [string, ReactNode][] = [
    [t('public.name'), <bdi key="name">{r.customerName}</bdi>],
    [t('public.reservationNumber'), <bdi key="no" dir="ltr" className="select-all">{r.reservationNumber}</bdi>],
  ];
  if (r.notes) rows.push([t('public.notesShort'), <bdi key="notes">{r.notes}</bdi>]);

  const addToCalendar = () =>
    downloadCalendarFile(
      r.reservationNumber,
      calendarFile({
        id: r.reservationNumber,
        title: t('public.calendarTitle', { restaurant, count: r.guestCount }),
        date: r.date,
        startTime: r.startTime,
        endTime: r.endTime,
        location: branch?.address,
        description: `${t('public.reservationNumber')}: ${r.reservationNumber}`,
      }),
    );

  return (
    <article className="overflow-hidden rounded-3xl border border-qr-line bg-qr-surface">
      <div className="px-5 py-5 sm:px-7">
        <p className="text-[15px] font-medium text-qr-accent">{t(`public.state.${r.status}`)}</p>
        <p className="mt-2 text-[44px] font-semibold leading-none tabular-nums">{formatTime(r.startTime)}</p>
        <p className="mt-2 text-lg">
          {formatDay(r.date, i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })},{' '}
          {t('public.guestsCount', { count: r.guestCount })}
        </p>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2 border-t border-dashed border-qr-line px-5 py-5 sm:px-7">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm text-qr-muted">{label}</dt>
            <dd className="mt-0.5 break-words text-[17px] font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {upcoming && (
        <div className="flex flex-wrap gap-2 px-5 pb-5 sm:px-7 [&>*]:flex-1 [&>*]:whitespace-nowrap">
          <button type="button" onClick={addToCalendar} className={quietButton}>
            <CalendarPlus className="h-[18px] w-[18px]" aria-hidden="true" />
            {t('public.addToCalendar')}
          </button>
          {directions && (
            <a href={directions} target="_blank" rel="noreferrer" className={quietButton}>
              <MapPin className="h-[18px] w-[18px]" aria-hidden="true" />
              {t('public.directions')}
            </a>
          )}
        </div>
      )}
      {children}
    </article>
  );
}
