import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Table } from '../../../types';
import { TableStatus } from '../../../types';
import Button from '../../../components/ui/Button';
import Input from '../../../components/ui/Input';
import Modal from '../../../components/ui/Modal';
import PhoneInput from '../../../components/ui/PhoneInput';
import { cn } from '../../../lib/utils';
import { useAvailableTables } from '../publicReservationsApi';
import { groupSlots } from '../public/days';
import {
  useCreateReservation,
  useStaffSlots,
  type CreateStaffReservationDto,
} from '../reservationsApi';
import { clock, endOf, fieldClass, labelClass } from './model';

type Source = 'PHONE' | 'WALKIN';

/**
 * A booking taken by staff. By phone: the day, a free time, a name and a way
 * to reach them. At the door: how many and which table, seated now.
 */
export function CreateReservationDialog({
  initialDate,
  today,
  tenantId,
  branchId,
  tables,
  defaultDuration,
  onClose,
  onCreated,
}: {
  initialDate: string;
  today: string;
  tenantId: string;
  branchId?: string;
  tables: Table[];
  defaultDuration: number;
  onClose: () => void;
  onCreated: (date: string) => void;
}) {
  const { t } = useTranslation(['reservations', 'common']);
  const [source, setSource] = useState<Source>('PHONE');
  const [form, setForm] = useState({
    date: initialDate < today ? today : initialDate,
    startTime: '',
    customTime: false,
    duration: defaultDuration,
    guestCount: 2,
    tableId: '',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    notes: '',
  });
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof form>) => {
    setError('');
    setForm((f) => ({ ...f, ...patch }));
  };
  const create = useCreateReservation();

  const walkin = source === 'WALKIN';
  const date = walkin ? today : form.date;
  const [now] = useState(() => clock());
  const startTime = walkin ? now : form.startTime;
  const endTime = startTime ? endOf(startTime, form.duration || defaultDuration) : '';

  const slots = useStaffSlots(date, form.guestCount, !walkin && !form.customTime);
  const groups = groupSlots(slots.data ?? [], date === today)
    .map((g) => ({ ...g, slots: g.slots.filter((s) => s.available) }))
    .filter((g) => g.slots.length > 0);
  const { data: windowTables } = useAvailableTables(
    tenantId,
    date,
    startTime,
    endTime,
    form.guestCount || undefined,
    branchId,
  );
  // At the door the table has to be empty this minute, not only unreserved.
  const emptyNow = new Set(tables.filter((x) => x.status === TableStatus.AVAILABLE).map((x) => x.id));
  const choices = (windowTables ?? [])
    .filter((x) => !walkin || emptyNow.has(x.id))
    .sort(
      (a, b) =>
        a.capacity - b.capacity || a.number.localeCompare(b.number, undefined, { numeric: true }),
    );
  const tableId = choices.some((x) => x.id === form.tableId) ? form.tableId : '';

  const submit = () => {
    const name = form.customerName.trim();
    const email = form.customerEmail.trim();
    if (!form.guestCount) return setError(t('create.guestsRequired'));
    if (walkin && !tableId) return setError(t('create.walkinTableRequired'));
    if (!walkin && !startTime) return setError(t('create.timeRequired'));
    if (!walkin && !name) return setError(t('create.nameRequired'));
    if (!walkin && !form.customerPhone && !email) return setError(t('create.contactRequired'));
    const payload: CreateStaffReservationDto = {
      date,
      startTime,
      endTime,
      guestCount: form.guestCount,
      customerName: name || undefined,
      customerPhone: form.customerPhone || undefined,
      customerEmail: email || undefined,
      notes: form.notes.trim() || undefined,
      tableId: tableId || undefined,
      source,
      autoSeat: walkin || undefined,
    };
    create.mutate(payload, { onSuccess: () => onCreated(date) });
  };

  const tableSelect = (
    <div>
      <label htmlFor="create-table" className={labelClass}>
        {t('create.table')}
      </label>
      <select
        id="create-table"
        value={tableId}
        disabled={!startTime}
        onChange={(e) => set({ tableId: e.target.value })}
        className={fieldClass}
      >
        <option value="">{walkin ? t('create.selectTable') : t('create.anyTable')}</option>
        {choices.map((table) => (
          <option key={table.id} value={table.id}>
            {t('table.tablePrefix')} {table.number} ({t('public.guestsCount', { count: table.capacity })})
          </option>
        ))}
      </select>
      {startTime && windowTables && choices.length === 0 && tables.length > 0 && (
        <p className="mt-1.5 text-sm text-amber-800">
          {walkin ? t('create.noEmptyTables') : t('create.noFreeTables')}
        </p>
      )}
    </div>
  );

  const guests = (
    <Input
      label={t('create.guests')}
      type="number"
      inputMode="numeric"
      min={1}
      max={100}
      value={form.guestCount || ''}
      onChange={(e) => set({ guestCount: Math.max(0, Math.floor(Number(e.target.value))) })}
    />
  );

  return (
    <Modal isOpen onClose={onClose} title={t('create.title')} size="lg">
      <form
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="tab-strip">
          {(['PHONE', 'WALKIN'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={source === s}
              onClick={() => {
                setSource(s);
                setError('');
              }}
              className={cn('tab', source === s && 'tab-on')}
            >
              {s === 'PHONE' ? t('create.sourcePhone') : t('create.sourceWalkin')}
            </button>
          ))}
        </div>

        {walkin ? (
          <>
            <p className="text-slate-600">{t('create.walkinHint')}</p>
            <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              {guests}
              {tableSelect}
              <Input
                label={t('create.nameOptional')}
                maxLength={100}
                value={form.customerName}
                onChange={(e) => set({ customerName: e.target.value })}
              />
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              <Input
                label={t('create.date')}
                type="date"
                min={today}
                value={form.date}
                onChange={(e) => set({ date: e.target.value, startTime: '' })}
              />
              {guests}
            </div>

            <div>
              <div className="flex items-center justify-between gap-3">
                <span className={labelClass}>{t('create.time')}</span>
                <button
                  type="button"
                  onClick={() => set({ customTime: !form.customTime, startTime: '' })}
                  className="-my-2 min-h-11 text-sm font-medium text-primary-700 hover:underline"
                >
                  {form.customTime ? t('create.useSlots') : t('create.customTime')}
                </button>
              </div>
              {form.customTime ? (
                <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                  <input
                    type="time"
                    aria-label={t('create.time')}
                    value={form.startTime}
                    onChange={(e) => set({ startTime: e.target.value })}
                    className={fieldClass}
                  />
                </div>
              ) : groups.length > 0 ? (
                <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
                  {groups
                    .flatMap((g) => g.slots)
                    .map((slot) => (
                      <button
                        key={slot.time}
                        type="button"
                        aria-pressed={form.startTime === slot.time}
                        onClick={() => set({ startTime: slot.time })}
                        className={cn(
                          'min-h-11 min-w-[4.25rem] rounded-lg border px-2 tabular-nums',
                          form.startTime === slot.time
                            ? 'border-primary-600 bg-primary-600 font-semibold text-white'
                            : 'border-slate-200 bg-white hover:border-slate-400',
                        )}
                      >
                        {slot.time}
                      </button>
                    ))}
                </div>
              ) : (
                <p className="text-slate-600">{slots.isLoading ? t('common:app.loading') : t('create.noSlots')}</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              <Input
                label={t('create.name')}
                maxLength={100}
                value={form.customerName}
                onChange={(e) => set({ customerName: e.target.value })}
              />
              <PhoneInput
                label={t('create.phone')}
                value={form.customerPhone}
                onChange={(customerPhone) => set({ customerPhone })}
              />
              <Input
                label={t('create.email')}
                type="email"
                maxLength={254}
                value={form.customerEmail}
                onChange={(e) => set({ customerEmail: e.target.value })}
              />
              {tableSelect}
              <Input
                label={t('create.duration')}
                type="number"
                min={15}
                step={15}
                value={form.duration || ''}
                onChange={(e) => set({ duration: Number(e.target.value) })}
              />
              <Input
                label={t('create.notes')}
                maxLength={500}
                value={form.notes}
                onChange={(e) => set({ notes: e.target.value })}
              />
            </div>
          </>
        )}

        {error && (
          <p role="alert" data-testid="create-error" className="rounded-lg bg-red-50 px-4 py-3 text-red-700">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('confirmDialog.keep')}
          </Button>
          <Button type="submit" className="flex-1" data-testid="create-submit" isLoading={create.isPending}>
            {walkin ? t('create.submitWalkin') : t('create.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
