import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BedDouble, RefreshCw } from 'lucide-react';
import { useInHouseGuests, type InHouseGuest } from '../../features/hotelPms/hotelPmsApi';
import { getApiErrorMessage } from '../../lib/api-error';
import type { RoomChargeTarget } from '../../types';

interface Props {
  value: RoomChargeTarget | null;
  onChange: (guest: RoomChargeTarget | null) => void;
}

/** In-house guests from the hotel PMS; the cashier picks whose room to charge. */
const RoomGuestPicker = ({ value, onChange }: Props) => {
  const { t } = useTranslation('pos');
  const [q, setQ] = useState('');
  const { data = [], isLoading, isError, error, refetch, isFetching } = useInHouseGuests(true);

  const guests = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr');
    if (!needle) return data;
    return data.filter(
      (g: InHouseGuest) =>
        g.roomNumber.toLocaleLowerCase('tr').includes(needle) ||
        g.guestName.toLocaleLowerCase('tr').includes(needle),
    );
  }, [data, q]);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('payment.room.search')}
          aria-label={t('payment.room.search')}
          className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={() => refetch()}
          className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
          aria-label={t('payment.room.refresh')}
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {isLoading && <p className="text-sm text-slate-500">{t('payment.room.loading')}</p>}
      {isError && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {getApiErrorMessage(error, t('payment.room.loadFailed'))}
        </p>
      )}
      {!isLoading && !isError && guests.length === 0 && (
        <p className="text-sm text-slate-500">{t('payment.room.empty')}</p>
      )}
      <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border border-slate-200">
        {guests.map((g) => {
          const selected = value?.reservationRef === g.reservationRef;
          return (
            <li key={g.reservationRef}>
              <button
                type="button"
                onClick={() =>
                  onChange(
                    selected
                      ? null
                      : {
                          reservationRef: g.reservationRef,
                          roomNumber: g.roomNumber,
                          guestName: g.guestName,
                        },
                  )
                }
                aria-pressed={selected}
                className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm ${
                  selected ? 'bg-primary-50 text-primary-800' : 'hover:bg-slate-50'
                }`}
              >
                <BedDouble className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="w-14 shrink-0 font-semibold tabular-nums">{g.roomNumber}</span>
                <span className="truncate">{g.guestName}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default RoomGuestPicker;
