import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Reservation, Table } from '../../../types';
import Badge from '../../../components/ui/Badge';
import Button from '../../../components/ui/Button';
import Input from '../../../components/ui/Input';
import Modal from '../../../components/ui/Modal';
import PhoneInput from '../../../components/ui/PhoneInput';
import ReservationDepositPanel from '../../../components/reservations/ReservationDepositPanel';
import { formatDay } from '../public/days';
import { formatTime, readablePhone } from '../public/utils';
import { useAvailableTables } from '../publicReservationsApi';
import { staffErrorMessage, useUpdateReservation } from '../reservationsApi';
import { fieldClass, labelClass } from './model';
import { STATUS_BADGE } from './ReservationRow';

const EDITABLE = ['PENDING', 'CONFIRMED', 'SEATED'];
const STEPS = ['createdAt', 'confirmedAt', 'seatedAt', 'completedAt', 'cancelledAt'] as const;

/** A booking in full: managers change it here, everyone else reads it. */
export function ReservationDetailDialog({
  reservation: r,
  tenantId,
  branchId,
  tables,
  canManage,
  onClose,
  onSaved,
}: {
  reservation: Reservation;
  tenantId: string;
  branchId?: string;
  tables: Table[];
  canManage: boolean;
  onClose: () => void;
  onSaved: (date: string) => void;
}) {
  const { t, i18n } = useTranslation(['reservations', 'common']);
  const [deposit, setDeposit] = useState<Reservation | null>(null);
  const [edit, setEdit] = useState({
    date: r.date.slice(0, 10),
    startTime: formatTime(r.startTime),
    endTime: formatTime(r.endTime),
    guestCount: r.guestCount,
    customerName: r.customerName,
    customerPhone: r.customerPhone || '',
    customerEmail: r.customerEmail || '',
    notes: r.notes || '',
    adminNotes: r.adminNotes || '',
    tableId: r.tableId || '',
  });
  const set = (patch: Partial<typeof edit>) => setEdit((e) => ({ ...e, ...patch }));
  const update = useUpdateReservation();
  const editable = canManage && EDITABLE.includes(r.status);

  const { data: free } = useAvailableTables(
    editable ? tenantId : '',
    edit.date,
    edit.startTime,
    edit.endTime,
    edit.guestCount || undefined,
    branchId,
  );
  const freeIds = useMemo(() => new Set((free ?? []).map((x) => x.id)), [free]);
  const badTimes = !!edit.startTime && !!edit.endTime && edit.endTime <= edit.startTime;

  const save = () =>
    update.mutate(
      {
        id: r.id,
        data: {
          date: edit.date,
          startTime: edit.startTime,
          endTime: edit.endTime,
          guestCount: edit.guestCount,
          customerName: edit.customerName.trim(),
          // null, not undefined: an emptied field has to be emptied there too.
          customerPhone: edit.customerPhone || null,
          customerEmail: edit.customerEmail.trim() || null,
          notes: edit.notes.trim() || null,
          adminNotes: edit.adminNotes.trim() || null,
          ...(edit.tableId !== (r.tableId || '') && { tableId: edit.tableId || null }),
        },
      },
      { onSuccess: () => onSaved(edit.date) },
    );

  const facts: [string, string | undefined][] = [
    [t('detail.dateTime'), `${formatDay(r.date, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}, ${formatTime(r.startTime)} - ${formatTime(r.endTime)}`],
    [t('detail.guests'), t('public.guestsCount', { count: r.guestCount })],
    [t('detail.table'), r.table ? `${t('table.tablePrefix')} ${r.table.number}` : t('table.unassigned')],
    [t('detail.phone'), r.customerPhone && readablePhone(r.customerPhone)],
    [t('detail.email'), r.customerEmail],
    [t('detail.guestNotes'), r.notes],
    [t('detail.adminNotes'), r.adminNotes],
  ];

  return (
    <Modal isOpen onClose={onClose} title={r.customerName} size="lg">
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <p className="select-all tabular-nums text-slate-500">{r.reservationNumber}</p>
          <Badge variant={STATUS_BADGE[r.status] ?? 'default'}>{t(`status.${r.status}`)}</Badge>
        </div>

        {r.rejectionReason && (
          <p className="rounded-lg bg-red-50 px-4 py-3 text-red-800">
            {t('detail.rejectionReason')}: {r.rejectionReason}
          </p>
        )}

        {editable ? (
          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <Input label={t('detail.editDate')} type="date" value={edit.date} onChange={(e) => set({ date: e.target.value })} />
            <Input
              label={t('detail.editGuests')}
              type="number"
              min={1}
              max={100}
              value={edit.guestCount || ''}
              onChange={(e) => set({ guestCount: Math.max(0, Math.floor(Number(e.target.value))) })}
            />
            <Input label={t('detail.editStartTime')} type="time" value={edit.startTime} onChange={(e) => set({ startTime: e.target.value })} />
            <Input
              label={t('detail.editEndTime')}
              type="time"
              value={edit.endTime}
              error={badTimes ? t('errors.endBeforeStart') : undefined}
              onChange={(e) => set({ endTime: e.target.value })}
            />
            <Input label={t('detail.editName')} maxLength={100} value={edit.customerName} onChange={(e) => set({ customerName: e.target.value })} />
            <PhoneInput label={t('detail.editPhone')} value={edit.customerPhone} onChange={(customerPhone) => set({ customerPhone })} />
            <Input label={t('detail.editEmail')} type="email" maxLength={254} value={edit.customerEmail} onChange={(e) => set({ customerEmail: e.target.value })} />
            <div>
              <label htmlFor="edit-table" className={labelClass}>
                {t('detail.table')}
              </label>
              <select id="edit-table" value={edit.tableId} onChange={(e) => set({ tableId: e.target.value })} className={fieldClass}>
                <option value="">{t('create.anyTable')}</option>
                {tables.map((table) => {
                  const current = table.id === r.tableId;
                  const small = table.capacity < edit.guestCount;
                  const taken = !small && !!free && !freeIds.has(table.id) && !current;
                  return (
                    <option key={table.id} value={table.id} disabled={small || taken}>
                      {t('table.tablePrefix')} {table.number} ({t('public.guestsCount', { count: table.capacity })})
                      {taken ? `, ${t('detail.tableConflict')}` : small ? `, ${t('detail.tableSmall')}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="edit-notes" className={labelClass}>
                {t('detail.guestNotes')}
              </label>
              <textarea id="edit-notes" rows={2} maxLength={500} value={edit.notes} onChange={(e) => set({ notes: e.target.value })} className={fieldClass} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="edit-admin-notes" className={labelClass}>
                {t('detail.adminNotes')}
              </label>
              <textarea
                id="edit-admin-notes"
                rows={2}
                maxLength={2000}
                placeholder={t('detail.adminNotesPlaceholder')}
                value={edit.adminNotes}
                onChange={(e) => set({ adminNotes: e.target.value })}
                className={fieldClass}
              />
            </div>
          </div>
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            {facts
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-slate-500">{label}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
          </dl>
        )}

        <ReservationDepositPanel reservation={{ ...r, ...deposit }} onUpdated={setDeposit} />

        <ul className="space-y-0.5 text-sm text-slate-500">
          {STEPS.map(
            (key) =>
              r[key] && (
                <li key={key}>
                  {t(`detail.${key}`)}:{' '}
                  {new Date(r[key]!).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })}
                </li>
              ),
          )}
        </ul>

        {update.isError && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-red-700">
            {staffErrorMessage(update.error)}
          </p>
        )}
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            {editable ? t('confirmDialog.keep') : t('common:app.close')}
          </Button>
          {editable && (
            <Button
              className="flex-1"
              isLoading={update.isPending}
              disabled={badTimes || !edit.guestCount || !edit.customerName.trim() || !edit.date || !edit.startTime || !edit.endTime}
              onClick={save}
            >
              {t('common:app.save')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
