import { useTranslation } from 'react-i18next';
import { MoreHorizontal, Phone } from 'lucide-react';
import type { Reservation } from '../../../types';
import { ReservationStatus } from '../../../types';
import Badge from '../../../components/ui/Badge';
import Button from '../../../components/ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu';
import { cn } from '../../../lib/utils';
import { formatDay } from '../public/days';
import { formatTime, readablePhone } from '../public/utils';
import { isDue, isInactive, mainAction, minutesLate } from './model';

export const STATUS_BADGE: Record<
  ReservationStatus,
  'warning' | 'info' | 'success' | 'danger' | 'default'
> = {
  [ReservationStatus.PENDING]: 'warning',
  [ReservationStatus.CONFIRMED]: 'info',
  [ReservationStatus.SEATED]: 'success',
  [ReservationStatus.COMPLETED]: 'default',
  [ReservationStatus.CANCELLED]: 'danger',
  [ReservationStatus.REJECTED]: 'danger',
  [ReservationStatus.NO_SHOW]: 'danger',
};

export interface RowHandlers {
  onOpen: (r: Reservation) => void;
  onConfirm: (r: Reservation) => void;
  onReject: (r: Reservation) => void;
  onSeat: (r: Reservation) => void;
  onSeatElsewhere: (r: Reservation) => void;
  onComplete: (r: Reservation) => void;
  onNoShow: (r: Reservation) => void;
  onCancel: (r: Reservation) => void;
}

/**
 * One booking: who comes when, and the one thing to do about it as a labelled
 * button. The rest waits in the menu, in words.
 */
export function ReservationRow({
  reservation: r,
  today,
  canManage,
  showDate,
  busy,
  handlers: h,
}: {
  reservation: Reservation;
  today: string;
  canManage: boolean;
  showDate: boolean;
  busy: boolean;
  handlers: RowHandlers;
}) {
  const { t, i18n } = useTranslation('reservations');
  const action = mainAction(r, today, canManage);
  const late = minutesLate(r, today);
  const pending = r.status === ReservationStatus.PENDING;
  const confirmed = r.status === ReservationStatus.CONFIRMED;
  const run = { confirm: h.onConfirm, seat: h.onSeat, complete: h.onComplete };

  const menu: { label: string; onClick: () => void; destructive?: boolean }[] = [
    { label: t(canManage ? 'actions.edit' : 'actions.view'), onClick: () => h.onOpen(r) },
  ];
  if (confirmed) menu.push({ label: t('actions.seatElsewhere'), onClick: () => h.onSeatElsewhere(r) });
  if (canManage && confirmed && r.date.slice(0, 10) <= today)
    menu.push({ label: t('actions.markNoShow'), onClick: () => h.onNoShow(r) });
  if (canManage && pending)
    menu.push({ label: t('actions.reject'), onClick: () => h.onReject(r), destructive: true });
  if (canManage && confirmed)
    menu.push({ label: t('actions.cancel'), onClick: () => h.onCancel(r), destructive: true });

  return (
    <li
      data-testid="reservation-row"
      className={cn(
        'grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[4.5rem_minmax(0,1fr)_6.5rem_7rem_15.5rem] sm:px-5',
        isInactive(r) && 'text-slate-500',
      )}
    >
      <div>
        {showDate && (
          <p className="text-xs text-slate-500">
            {formatDay(r.date, i18n.language, { day: 'numeric', month: 'short' })}
          </p>
        )}
        <p className="text-lg font-semibold tabular-nums">{formatTime(r.startTime)}</p>
      </div>

      <button type="button" onClick={() => h.onOpen(r)} className="min-w-0 text-start">
        <span className="block truncate font-medium">
          <bdi>{r.customerName}</bdi>
        </span>
        <span className="block truncate text-sm text-slate-500">
          {t('public.guestsCount', { count: r.guestCount })}
          <span className="sm:hidden">
            {', '}
            {r.table ? `${t('table.tablePrefix')} ${r.table.number}` : t('table.unassigned')}
          </span>
          {r.notes && `, ${r.notes}`}
        </span>
        {(late > 0 || r.depositStatus === 'HELD') && (
          <span className="mt-0.5 flex gap-3 text-sm font-medium text-amber-800">
            {late > 0 && t('late', { count: late })}
            {r.depositStatus === 'HELD' && t('deposit.badge')}
          </span>
        )}
      </button>

      <p className="hidden text-sm sm:block">
        {r.table ? `${t('table.tablePrefix')} ${r.table.number}` : <span className="text-slate-500">{t('table.unassigned')}</span>}
      </p>
      <div className="justify-self-end sm:justify-self-start">
        <Badge variant={STATUS_BADGE[r.status] ?? 'default'}>{t(`status.${r.status}`)}</Badge>
      </div>

      <div
        className={cn(
          'col-span-3 items-center justify-end gap-1.5 sm:col-span-1 sm:flex',
          // On a phone a booking with nothing left to do is one line; a tap opens it.
          action || menu.length > 1 ? 'flex' : 'hidden',
        )}
      >
        {r.customerPhone && (action || confirmed || pending) && (
          <a
            href={`tel:${r.customerPhone}`}
            aria-label={t('actions.call', { phone: readablePhone(r.customerPhone) })}
            title={readablePhone(r.customerPhone)}
            className="flex h-11 w-11 items-center justify-center rounded-btn text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
          </a>
        )}
        {action && (
          <Button
            variant={isDue(r, action) ? 'primary' : 'secondary'}
            className="flex-1 sm:min-w-[7.5rem] sm:flex-none"
            disabled={busy}
            onClick={() => run[action](r)}
          >
            {r.status === ReservationStatus.NO_SHOW ? t('actions.seatLate') : t(`actions.${action}`)}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t('actions.more', { name: r.customerName })}
            className="h-11 w-11 rounded-btn text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-[12rem] whitespace-nowrap">
            {menu.map((item) => (
              <DropdownMenuItem
                key={item.label}
                destructive={item.destructive}
                disabled={busy}
                className="min-h-11"
                onClick={item.onClick}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
