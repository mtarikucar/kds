import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Clock } from 'lucide-react';
import { TableStatus } from '../../../types';
import Button from '../../../components/ui/Button';
import Input from '../../../components/ui/Input';
import Modal from '../../../components/ui/Modal';
import type { EditorTable } from '../floorEditorStore';

/** Bounds of the backend. */
const MAX_SEATS = 200;

interface FormProps {
  /** The table to change; without it a new one. */
  table?: EditorTable;
  suggestedNumber: string;
  saving: boolean;
  onClose: () => void;
  onSubmit: (data: { number: string; capacity: number }) => void;
}

/** Number and seats of a new or an existing table. Mount it to open it. */
export function TableForm({ table, suggestedNumber, saving, onClose, onSubmit }: FormProps) {
  const { t } = useTranslation('common');
  const [number, setNumber] = useState(table?.number ?? suggestedNumber);
  const [seats, setSeats] = useState(String(table?.capacity ?? 4));
  const [tried, setTried] = useState(false);
  const name = number.trim();
  const capacity = Number(seats);
  const seatsOk = Number.isInteger(capacity) && capacity >= 1 && capacity <= MAX_SEATS;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (name && seatsOk) onSubmit({ number: name, capacity });
  };
  return (
    <Modal isOpen onClose={onClose} title={t(table ? 'admin.editTable' : 'admin.addTable')} size="sm">
      <form onSubmit={submit} noValidate className="space-y-4">
        <Input
          label={t('admin.tableNumber')}
          placeholder={t('admin.tableNumberPlaceholder')}
          maxLength={32}
          autoFocus
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          error={tried && !name ? t('admin.tableNumberRequired') : undefined}
        />
        <Input
          label={t('admin.capacity')}
          type="number"
          min={1}
          max={MAX_SEATS}
          value={seats}
          onChange={(e) => setSeats(e.target.value)}
          error={tried && !seatsOk ? t('admin.capacityRange') : undefined}
        />
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>{t('app.cancel')}</Button>
          <Button type="submit" className="flex-1" isLoading={saving}>{t(table ? 'app.update' : 'app.create')}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Deleting a table is for good: say what sits on it. */
export function TableDelete({ table, deleting, onClose, onConfirm }: { table: EditorTable; deleting: boolean; onClose: () => void; onConfirm: () => void }) {
  const { t } = useTranslation('common');
  const booking = table.upcomingReservation;
  return (
    <Modal isOpen onClose={onClose} title={t('admin.deleteTable')} size="sm">
      <div className="space-y-4">
        <div>
          <p className="text-sm text-slate-700">{t('admin.deleteTableConfirm')}</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{t('admin.tableNumberLabel', { number: table.number })}</p>
        </div>
        {table.status === TableStatus.OCCUPIED && (
          <p className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t('admin.deleteOccupiedWarning')}
          </p>
        )}
        {booking && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t('admin.deleteReservationWarning')}: {booking.startTime} · {booking.customerName}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>{t('app.cancel')}</Button>
          <Button type="button" variant="danger" className="flex-1" isLoading={deleting} onClick={onConfirm}>{t('app.delete')}</Button>
        </div>
      </div>
    </Modal>
  );
}
