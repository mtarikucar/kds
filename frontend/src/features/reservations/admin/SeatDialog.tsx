import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Reservation, Table } from '../../../types';
import { TableStatus } from '../../../types';
import Button from '../../../components/ui/Button';
import Modal from '../../../components/ui/Modal';
import { cn } from '../../../lib/utils';

/** Pick the table a party sits down at: the free ones, best fit first. */
export function SeatDialog({
  reservation: r,
  tables,
  isSeating,
  onSeat,
  onClose,
}: {
  reservation: Reservation;
  tables: Table[];
  isSeating: boolean;
  onSeat: (tableId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['reservations', 'common']);
  const [picked, setPicked] = useState('');
  const planned = tables.find((x) => x.id === r.tableId);
  const free = tables
    .filter(
      (x) =>
        x.status === TableStatus.AVAILABLE ||
        (x.status === TableStatus.RESERVED && x.reservationHoldId === r.id),
    )
    .sort(
      (a, b) =>
        Number(a.capacity < r.guestCount) - Number(b.capacity < r.guestCount) ||
        a.capacity - b.capacity ||
        a.number.localeCompare(b.number, undefined, { numeric: true }),
    );

  return (
    <Modal isOpen onClose={onClose} title={t('seatDialog.title', { name: r.customerName })} size="md">
      <div className="space-y-5">
        <p className="text-slate-600">
          {planned && planned.status === TableStatus.OCCUPIED
            ? t('seatDialog.plannedBusy', { number: planned.number })
            : t('seatDialog.pick', { guests: t('public.guestsCount', { count: r.guestCount }) })}
        </p>
        {planned?.status === TableStatus.OCCUPIED && (
          <Button variant="outline" className="w-full" disabled={isSeating} onClick={() => onSeat(planned.id)}>
            {t('seatDialog.alreadyThere', { number: planned.number })}
          </Button>
        )}
        {free.length === 0 ? (
          <p className="rounded-xl bg-slate-100 px-4 py-3">{t('seatDialog.none')}</p>
        ) : (
          <div className="grid max-h-[45vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {free.map((table) => (
              <button
                key={table.id}
                type="button"
                aria-pressed={picked === table.id}
                onClick={() => setPicked(table.id)}
                className={cn(
                  'rounded-xl border px-2 py-3 text-center',
                  picked === table.id
                    ? 'border-primary-600 bg-primary-600 text-white'
                    : 'border-slate-200 bg-white hover:border-slate-400',
                )}
              >
                <span className="block truncate font-semibold">
                  {t('table.tablePrefix')} {table.number}
                </span>
                <span className="block text-sm opacity-80">
                  {t('public.guestsCount', { count: table.capacity })}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            {t('confirmDialog.keep')}
          </Button>
          <Button className="flex-1" disabled={!picked} isLoading={isSeating} onClick={() => onSeat(picked)}>
            {t('actions.seat')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
