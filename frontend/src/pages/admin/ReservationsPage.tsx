import { useState, useMemo, useEffect } from 'react';
import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarDays,
  CalendarClock,
  Clock,
  Users,
  CheckCircle,
  Search,
  Eye,
  UserCheck,
  UserX,
  Ban,
  LogIn,
  CheckSquare,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Plus,
} from 'lucide-react';
import {
  useReservations,
  useReservationStats,
  useReservationSettings,
  useCreateReservation,
  useConfirmReservation,
  useRejectReservation,
  useSeatReservation,
  useCompleteReservation,
  useNoShowReservation,
  useCancelReservation,
  useUpdateReservation,
} from '../../features/reservations/reservationsApi';
import type { CreateStaffReservationPayload, ReservationQueryParams } from '../../features/reservations/reservationsApi';
import { usePendingReservationCount } from '../../features/reservations/usePendingReservationCount';
import { useReservationsSocket } from '../../features/reservations/useReservationsSocket';
import {
  useAvailableSlots,
  useAvailableTables,
} from '../../features/reservations/publicReservationsApi';
import { useTables } from '../../features/tables/tablesApi';
import { useAuthStore } from '../../store/authStore';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import type { Reservation, UpdateReservationDto } from '../../types';
import { ReservationStatus } from '../../types';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Badge from '../../components/ui/Badge';
import Spinner from '../../components/ui/Spinner';
import FeatureGate from '../../components/subscriptions/FeatureGate';

type StatusFilter = 'ALL' | ReservationStatus;
type ViewTab = 'day' | 'pending' | 'upcoming';

const PAGE_SIZE = 20;
/** Planning horizon of the Yaklaşan strip (days beyond today). */
const UPCOMING_DAYS = 14;

// ---------------------------------------------------------------------------
// Date/time helpers. Reservation.date is a UTC-midnight-anchored @db.Date ISO
// string ("2026-07-22T00:00:00.000Z"); always take the YYYY-MM-DD part and
// re-anchor LOCALLY for display, so negative-offset timezones don't render
// the previous weekday. Query params are the staff's LOCAL calendar date.
// ---------------------------------------------------------------------------

const toDateStr = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const dateKeyOf = (isoDate: string): string => isoDate.slice(0, 10);

const localDateOf = (dateStr: string): Date => {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

const addDaysStr = (dateStr: string, days: number): string => {
  const d = localDateOf(dateStr);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
};

/** 24h HH:mm — accepts HH:mm or HH:mm:ss. */
const formatTime24 = (time?: string): string => {
  if (!time) return '';
  const [h, m] = time.split(':');
  return `${h.padStart(2, '0')}:${(m ?? '00').padStart(2, '0')}`;
};

const addMinutesToTime = (hhmm: string, minutes: number): string => {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (h * 60 + m + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Current local time rounded UP to the next 5 minutes (walk-in default). */
const nowRoundedTime = (): string => {
  const d = new Date();
  const total = Math.min(Math.ceil((d.getHours() * 60 + d.getMinutes()) / 5) * 5, 23 * 60 + 55);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const getStatusBadge = (
  status: ReservationStatus,
  t: (key: string) => string,
): { variant: 'default' | 'info' | 'success' | 'warning' | 'danger'; label: string } => {
  switch (status) {
    case ReservationStatus.PENDING:
      return { variant: 'warning', label: t('reservations:status.PENDING') };
    case ReservationStatus.CONFIRMED:
      return { variant: 'info', label: t('reservations:status.CONFIRMED') };
    case ReservationStatus.REJECTED:
      return { variant: 'danger', label: t('reservations:status.REJECTED') };
    case ReservationStatus.SEATED:
      return { variant: 'success', label: t('reservations:status.SEATED') };
    case ReservationStatus.COMPLETED:
      return { variant: 'default', label: t('reservations:status.COMPLETED') };
    case ReservationStatus.CANCELLED:
      return { variant: 'danger', label: t('reservations:status.CANCELLED') };
    case ReservationStatus.NO_SHOW:
      return { variant: 'warning', label: t('reservations:status.NO_SHOW') };
    default:
      return { variant: 'default', label: String(status) };
  }
};

const TERMINAL_STATUSES: ReservationStatus[] = [
  ReservationStatus.REJECTED,
  ReservationStatus.COMPLETED,
  ReservationStatus.CANCELLED,
  ReservationStatus.NO_SHOW,
];

const inputClass =
  'w-full px-3.5 py-2 border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 hover:border-slate-300 transition-all duration-200';

// ---------------------------------------------------------------------------
// Create modal (Yeni Rezervasyon) — staff PHONE entry / WALKIN quick-seat.
// ---------------------------------------------------------------------------

interface CreateReservationModalProps {
  today: string;
  onClose: () => void;
}

const CreateReservationModal = ({ today, onClose }: CreateReservationModalProps) => {
  const { t } = useTranslation(['reservations', 'common']);
  const tenantId = useAuthStore((s) => s.user?.tenantId);
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { data: settings } = useReservationSettings();
  const { mutate: createReservation, isPending: isCreating } = useCreateReservation();

  const [source, setSource] = useState<'PHONE' | 'WALKIN'>('PHONE');
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [guestCount, setGuestCount] = useState(2);
  const [tableId, setTableId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const defaultDuration = settings?.defaultDuration ?? 120;
  const effectiveEnd = endTime || (startTime ? addMinutesToTime(startTime, defaultDuration) : '');

  const { data: slots } = useAvailableSlots(
    tenantId ?? '',
    date,
    guestCount,
    branchId ?? undefined,
  );
  const availableSlots = useMemo(() => (slots ?? []).filter((s) => s.available), [slots]);

  // Free capacity-fitting tables for the chosen window — the same public
  // availability endpoint the guest wizard uses, keyed by our tenantId.
  const { data: availableTables } = useAvailableTables(
    tenantId ?? '',
    date,
    startTime,
    effectiveEnd,
    guestCount,
    branchId ?? undefined,
  );

  const handleSourceChange = (next: 'PHONE' | 'WALKIN') => {
    setSource(next);
    if (next === 'WALKIN') {
      // Walk-ins are by definition "now, today".
      setDate(today);
      if (!startTime) {
        const start = nowRoundedTime();
        setStartTime(start);
        setEndTime(addMinutesToTime(start, defaultDuration));
      }
    }
  };

  const handleStartChange = (value: string) => {
    setStartTime(value);
    setEndTime(value ? addMinutesToTime(value, defaultDuration) : '');
    setTableId('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setFormError(t('reservations:create.errors.nameRequired'));
      return;
    }
    if (!startTime) {
      setFormError(t('reservations:create.errors.timeRequired'));
      return;
    }
    if (effectiveEnd && effectiveEnd <= startTime) {
      setFormError(t('reservations:create.errors.endAfterStart'));
      return;
    }
    if (source === 'WALKIN' && !tableId) {
      setFormError(t('reservations:create.errors.walkinTableRequired'));
      return;
    }
    if (source === 'PHONE' && !customerPhone.trim() && !customerEmail.trim()) {
      setFormError(t('reservations:create.errors.contactRequired'));
      return;
    }
    setFormError(null);

    const payload: CreateStaffReservationPayload = {
      date,
      startTime,
      endTime: effectiveEnd || undefined,
      guestCount,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim() || undefined,
      customerEmail: customerEmail.trim() || undefined,
      notes: notes.trim() || undefined,
      adminNotes: adminNotes.trim() || undefined,
      tableId: tableId || undefined,
      source,
      autoSeat: source === 'WALKIN' ? true : undefined,
    };
    createReservation(payload, { onSuccess: onClose });
  };

  return (
    <Modal isOpen onClose={onClose} title={t('reservations:create.title')} size="lg">
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Source */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            {t('reservations:create.source')}
          </label>
          <div className="flex gap-1 p-1 bg-slate-100 rounded-xl w-fit">
            {(['PHONE', 'WALKIN'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => handleSourceChange(s)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                  source === s ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {s === 'PHONE'
                  ? t('reservations:create.sourcePhone')
                  : t('reservations:create.sourceWalkin')}
              </button>
            ))}
          </div>
          {source === 'WALKIN' && (
            <p className="mt-1.5 text-xs text-slate-500">{t('reservations:create.walkinHint')}</p>
          )}
        </div>

        {/* Date + times */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.date')}
            </label>
            <input
              type="date"
              aria-label={t('reservations:create.date')}
              value={date}
              disabled={source === 'WALKIN'}
              onChange={(e) => {
                setDate(e.target.value);
                setTableId('');
              }}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.startTime')}
            </label>
            <input
              type="time"
              aria-label={t('reservations:create.startTime')}
              value={startTime}
              onChange={(e) => handleStartChange(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.endTime')}
            </label>
            <input
              type="time"
              aria-label={t('reservations:create.endTime')}
              value={effectiveEnd}
              onChange={(e) => setEndTime(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        {/* Slot suggestions (phone entry) */}
        {source === 'PHONE' && (
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1.5">
              {t('reservations:create.availableSlots')}
            </p>
            {availableSlots.length === 0 ? (
              <p className="text-xs text-slate-400">{t('reservations:create.noSlots')}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {availableSlots.map((slot) => (
                  <button
                    key={slot.time}
                    type="button"
                    onClick={() => handleStartChange(slot.time)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      startTime === slot.time
                        ? 'bg-primary-500 text-white border-primary-500'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-primary-300'
                    }`}
                  >
                    {formatTime24(slot.time)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Guests + table */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.guests')}
            </label>
            <input
              type="number"
              min={1}
              aria-label={t('reservations:create.guests')}
              value={guestCount}
              onChange={(e) => {
                setGuestCount(Math.max(1, parseInt(e.target.value, 10) || 1));
                setTableId('');
              }}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.table')}
              {source === 'WALKIN' && <span className="text-red-500"> *</span>}
            </label>
            <select
              aria-label={t('reservations:create.table')}
              value={tableId}
              onChange={(e) => setTableId(e.target.value)}
              className={inputClass}
            >
              <option value="">
                {source === 'WALKIN'
                  ? t('reservations:create.selectTable')
                  : t('reservations:create.noTable')}
              </option>
              {(availableTables ?? []).map((table) => (
                <option key={table.id} value={table.id}>
                  {t('reservations:table.tablePrefix')} {table.number} ({table.capacity}{' '}
                  {t('reservations:detail.seats')})
                </option>
              ))}
            </select>
            {!startTime ? (
              <p className="mt-1 text-xs text-slate-400">{t('reservations:create.pickTimeFirst')}</p>
            ) : availableTables && availableTables.length === 0 ? (
              <p className="mt-1 text-xs text-amber-600">{t('reservations:create.noTablesFree')}</p>
            ) : null}
          </div>
        </div>

        {/* Contact */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.name')} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              aria-label={t('reservations:create.name')}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.phone')}
            </label>
            <input
              type="tel"
              aria-label={t('reservations:create.phone')}
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.email')}
            </label>
            <input
              type="email"
              aria-label={t('reservations:create.email')}
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>
        {source === 'PHONE' && (
          <p className="text-xs text-slate-500 -mt-3">{t('reservations:create.contactHint')}</p>
        )}

        {/* Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.notes')}
            </label>
            <textarea
              rows={2}
              aria-label={t('reservations:create.notes')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`${inputClass} resize-none`}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:create.adminNotes')}
            </label>
            <textarea
              rows={2}
              aria-label={t('reservations:create.adminNotes')}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              className={`${inputClass} resize-none`}
            />
          </div>
        </div>

        {formError && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            <p className="text-sm text-red-700">{formError}</p>
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('common:app.cancel')}
          </Button>
          <Button type="submit" className="flex-1" isLoading={isCreating}>
            {source === 'WALKIN'
              ? t('reservations:create.submitWalkin')
              : t('reservations:create.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Detail modal — full edit + in-modal lifecycle actions.
// ---------------------------------------------------------------------------

interface ReservationDetailModalProps {
  reservation: Reservation;
  onClose: () => void;
  onSave: (id: string, data: UpdateReservationDto) => void;
  isSaving: boolean;
  isActionPending: boolean;
  onConfirm: (id: string) => void;
  onRejectRequest: (id: string) => void;
  onSeat: (id: string) => void;
  onComplete: (id: string) => void;
  onNoShow: (id: string) => void;
  onCancelRequest: (id: string) => void;
}

const ReservationDetailModal = ({
  reservation,
  onClose,
  onSave,
  isSaving,
  isActionPending,
  onConfirm,
  onRejectRequest,
  onSeat,
  onComplete,
  onNoShow,
  onCancelRequest,
}: ReservationDetailModalProps) => {
  const { t, i18n } = useTranslation(['reservations', 'common']);
  const tenantId = useAuthStore((s) => s.user?.tenantId);
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { data: tables } = useTables();

  const [editDate, setEditDate] = useState(dateKeyOf(reservation.date));
  const [editStart, setEditStart] = useState(formatTime24(reservation.startTime));
  const [editEnd, setEditEnd] = useState(formatTime24(reservation.endTime));
  const [editGuests, setEditGuests] = useState(reservation.guestCount);
  const [editName, setEditName] = useState(reservation.customerName);
  const [editPhone, setEditPhone] = useState(reservation.customerPhone || '');
  const [editEmail, setEditEmail] = useState(reservation.customerEmail || '');
  const [editNotes, setEditNotes] = useState(reservation.notes || '');
  const [editAdminNotes, setEditAdminNotes] = useState(reservation.adminNotes || '');
  const [editTableId, setEditTableId] = useState(reservation.tableId || '');

  const isTerminal = TERMINAL_STATUSES.includes(reservation.status);
  const statusBadge = getStatusBadge(reservation.status, t);

  // Conflict-aware table picker: free tables for the EDITED window; the
  // reservation's own table always stays selectable (it blocks itself).
  const { data: availableTables } = useAvailableTables(
    tenantId ?? '',
    editDate,
    editStart,
    editEnd,
    editGuests,
    branchId ?? undefined,
  );
  const availableIds = useMemo(
    () => new Set((availableTables ?? []).map((table) => table.id)),
    [availableTables],
  );
  const availabilityKnown = !!availableTables;

  const handleSave = () => {
    onSave(reservation.id, {
      date: editDate,
      startTime: editStart,
      endTime: editEnd,
      guestCount: editGuests,
      customerName: editName.trim() || undefined,
      customerPhone: editPhone.trim() || undefined,
      customerEmail: editEmail.trim() || undefined,
      notes: editNotes.trim() || undefined,
      adminNotes: editAdminNotes,
      tableId: editTableId || undefined,
    });
  };

  return (
    <Modal isOpen onClose={onClose} title={t('reservations:detail.title')} size="lg">
      <div className="space-y-5">
        {/* Number + status */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">
              {t('reservations:detail.reservationNumber')}
            </p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">
              #{reservation.reservationNumber}
            </p>
          </div>
          <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
        </div>

        {/* Lifecycle actions */}
        {!isTerminal && (
          <div className="flex flex-wrap gap-2">
            {reservation.status === ReservationStatus.PENDING && (
              <>
                <Button
                  size="sm"
                  onClick={() => onConfirm(reservation.id)}
                  disabled={isActionPending}
                >
                  <UserCheck className="h-4 w-4 me-1.5" />
                  {t('reservations:actions.confirm')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-red-600"
                  onClick={() => onRejectRequest(reservation.id)}
                  disabled={isActionPending}
                >
                  <UserX className="h-4 w-4 me-1.5" />
                  {t('reservations:actions.reject')}
                </Button>
              </>
            )}
            {reservation.status === ReservationStatus.CONFIRMED && (
              <>
                <Button
                  size="sm"
                  onClick={() => onSeat(reservation.id)}
                  disabled={isActionPending}
                >
                  <LogIn className="h-4 w-4 me-1.5" />
                  {t('reservations:actions.seat')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-amber-600"
                  onClick={() => onNoShow(reservation.id)}
                  disabled={isActionPending}
                >
                  <AlertTriangle className="h-4 w-4 me-1.5" />
                  {t('reservations:actions.noShow')}
                </Button>
              </>
            )}
            {reservation.status === ReservationStatus.SEATED && (
              <Button
                size="sm"
                onClick={() => onComplete(reservation.id)}
                disabled={isActionPending}
              >
                <CheckSquare className="h-4 w-4 me-1.5" />
                {t('reservations:actions.complete')}
              </Button>
            )}
            {(reservation.status === ReservationStatus.PENDING ||
              reservation.status === ReservationStatus.CONFIRMED) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onCancelRequest(reservation.id)}
                disabled={isActionPending}
              >
                <Ban className="h-4 w-4 me-1.5" />
                {t('reservations:actions.cancel')}
              </Button>
            )}
          </div>
        )}

        {/* Guest note / rejection reason */}
        {reservation.notes && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5">
            <p className="text-xs text-amber-700 uppercase tracking-wider font-semibold mb-1">
              {t('reservations:detail.guestNotes')}
            </p>
            <p className="text-sm text-amber-800">{reservation.notes}</p>
          </div>
        )}
        {reservation.rejectionReason && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3.5">
            <p className="text-xs text-red-700 uppercase tracking-wider font-semibold mb-1">
              {t('reservations:detail.rejectionReason')}
            </p>
            <p className="text-sm text-red-800">{reservation.rejectionReason}</p>
          </div>
        )}

        {/* Full edit grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.date')}
            </label>
            <input
              type="date"
              aria-label={t('reservations:detail.date')}
              value={editDate}
              disabled={isTerminal}
              onChange={(e) => setEditDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.startTime')}
            </label>
            <input
              type="time"
              aria-label={t('reservations:detail.startTime')}
              value={editStart}
              disabled={isTerminal}
              onChange={(e) => setEditStart(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.endTime')}
            </label>
            <input
              type="time"
              aria-label={t('reservations:detail.endTime')}
              value={editEnd}
              disabled={isTerminal}
              onChange={(e) => setEditEnd(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.guests')}
            </label>
            <input
              type="number"
              min={1}
              aria-label={t('reservations:detail.guests')}
              value={editGuests}
              disabled={isTerminal}
              onChange={(e) => setEditGuests(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.assignTable')}
            </label>
            <select
              aria-label={t('reservations:detail.assignTable')}
              value={editTableId}
              disabled={isTerminal}
              onChange={(e) => setEditTableId(e.target.value)}
              className={inputClass}
            >
              <option value="">{t('reservations:detail.noTable')}</option>
              {(tables ?? []).map((table) => {
                const conflicting =
                  availabilityKnown &&
                  !availableIds.has(table.id) &&
                  table.id !== reservation.tableId;
                return (
                  <option
                    key={table.id}
                    value={table.id}
                    disabled={conflicting}
                    title={conflicting ? t('reservations:detail.tableConflictTooltip') : undefined}
                  >
                    {t('reservations:table.tablePrefix')} {table.number} ({table.capacity}{' '}
                    {t('reservations:detail.seats')})
                    {conflicting ? ` — ${t('reservations:detail.tableConflict')}` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.customer')}
            </label>
            <input
              type="text"
              aria-label={t('reservations:detail.customer')}
              value={editName}
              disabled={isTerminal}
              onChange={(e) => setEditName(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.phone')}
            </label>
            <input
              type="tel"
              aria-label={t('reservations:detail.phone')}
              value={editPhone}
              disabled={isTerminal}
              onChange={(e) => setEditPhone(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.email')}
            </label>
            <input
              type="email"
              aria-label={t('reservations:detail.email')}
              value={editEmail}
              disabled={isTerminal}
              onChange={(e) => setEditEmail(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.guestNotes')}
            </label>
            <textarea
              rows={2}
              aria-label={t('reservations:detail.guestNotes')}
              value={editNotes}
              disabled={isTerminal}
              onChange={(e) => setEditNotes(e.target.value)}
              className={`${inputClass} resize-none`}
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:detail.adminNotes')}
            </label>
            <textarea
              rows={2}
              aria-label={t('reservations:detail.adminNotes')}
              value={editAdminNotes}
              placeholder={t('reservations:detail.adminNotesPlaceholder')}
              onChange={(e) => setEditAdminNotes(e.target.value)}
              className={`${inputClass} resize-none`}
            />
          </div>
        </div>

        {/* Timestamps */}
        <div className="border-t border-slate-100 pt-4">
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
            <p>
              {t('reservations:detail.createdAt')}:{' '}
              {new Date(reservation.createdAt).toLocaleString(i18n.language, { hour12: false })}
            </p>
            {reservation.confirmedAt && (
              <p>
                {t('reservations:detail.confirmedAt')}:{' '}
                {new Date(reservation.confirmedAt).toLocaleString(i18n.language, { hour12: false })}
              </p>
            )}
            {reservation.seatedAt && (
              <p>
                {t('reservations:detail.seatedAt')}:{' '}
                {new Date(reservation.seatedAt).toLocaleString(i18n.language, { hour12: false })}
              </p>
            )}
            {reservation.completedAt && (
              <p>
                {t('reservations:detail.completedAt')}:{' '}
                {new Date(reservation.completedAt).toLocaleString(i18n.language, { hour12: false })}
              </p>
            )}
            {reservation.cancelledAt && (
              <p>
                {t('reservations:detail.cancelledAt')}:{' '}
                {new Date(reservation.cancelledAt).toLocaleString(i18n.language, { hour12: false })}
              </p>
            )}
          </div>
        </div>

        {/* Save / close */}
        <div className="flex gap-3 pt-1">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('common:app.cancel')}
          </Button>
          <Button type="button" className="flex-1" onClick={handleSave} isLoading={isSaving}>
            {t('common:app.save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const ReservationsPage = () => {
  const { t, i18n } = useTranslation(['reservations', 'common']);

  const today = toDateStr(new Date());
  const [viewTab, setViewTab] = useState<ViewTab>('day');
  const [selectedDate, setSelectedDate] = useState(today);
  const [upcomingDate, setUpcomingDate] = useState(today);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedReservation, setSelectedReservation] = useState<Reservation | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  // Reject flow collects an optional reason (sent to the guest).
  const [rejectDialog, setRejectDialog] = useState<{ id: string; reason: string } | null>(null);

  // Confirmation dialog (cancel / no-show)
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ open: false, title: '', message: '', onConfirm: () => {} });

  // 300ms debounced search
  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  // Live invalidation on reservation:new / reservation:updated
  useReservationsSocket();

  const effectiveDate =
    viewTab === 'day' ? selectedDate : viewTab === 'upcoming' ? upcomingDate : today;

  const listParams: ReservationQueryParams =
    viewTab === 'pending'
      ? {
          dateFrom: today,
          status: ReservationStatus.PENDING,
          search: debouncedSearch || undefined,
          page: currentPage,
          limit: PAGE_SIZE,
        }
      : {
          date: effectiveDate,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          search: debouncedSearch || undefined,
          page: currentPage,
          limit: PAGE_SIZE,
        };

  const { data: paginatedData, isLoading } = useReservations(listParams);
  const meta = paginatedData?.meta;

  // Bekleyenler inbox is cross-date: guarantee soonest-first ordering
  // client-side too (backend sorts date asc, startTime asc).
  const reservations = useMemo(() => {
    const rows = paginatedData?.data ?? [];
    if (viewTab !== 'pending') return rows;
    return [...rows].sort((a, b) =>
      dateKeyOf(a.date) === dateKeyOf(b.date)
        ? a.startTime.localeCompare(b.startTime)
        : dateKeyOf(a.date).localeCompare(dateKeyOf(b.date)),
    );
  }, [paginatedData, viewTab]);

  // Yaklaşan strip: one ranged fetch grouped client-side into per-day counts.
  const { data: upcomingRange } = useReservations(
    { dateFrom: today, dateTo: addDaysStr(today, UPCOMING_DAYS), limit: 500 },
    { enabled: viewTab === 'upcoming' },
  );
  const upcomingCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const active: string[] = [
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.SEATED,
    ];
    for (const r of upcomingRange?.data ?? []) {
      if (!active.includes(r.status)) continue;
      const key = dateKeyOf(r.date);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [upcomingRange]);
  const upcomingDays = useMemo(
    () => Array.from({ length: UPCOMING_DAYS + 1 }, (_, i) => addDaysStr(today, i)),
    [today],
  );

  const { data: stats } = useReservationStats(effectiveDate);
  const { data: pendingCountData } = usePendingReservationCount();
  const pendingCount = pendingCountData?.count ?? 0;

  // Mutations
  const { mutate: confirmReservation, isPending: isConfirming } = useConfirmReservation();
  const { mutate: rejectReservation, isPending: isRejecting } = useRejectReservation();
  const { mutate: seatReservation, isPending: isSeating } = useSeatReservation();
  const { mutate: completeReservation, isPending: isCompleting } = useCompleteReservation();
  const { mutate: noShowReservation, isPending: isMarkingNoShow } = useNoShowReservation();
  const { mutate: cancelReservation, isPending: isCancelling } = useCancelReservation();
  const { mutate: updateReservation, isPending: isUpdating } = useUpdateReservation();

  const isActionPending =
    isConfirming || isRejecting || isSeating || isCompleting || isMarkingNoShow || isCancelling;

  // Handlers
  const handleViewChange = (view: ViewTab) => {
    setViewTab(view);
    setCurrentPage(1);
  };
  const handleDateChange = (date: string) => {
    if (viewTab === 'upcoming') setUpcomingDate(date);
    else setSelectedDate(date);
    setCurrentPage(1);
  };
  const handleStatusChange = (status: StatusFilter) => {
    setStatusFilter(status);
    setCurrentPage(1);
  };
  const handleStatCardClick = (status: StatusFilter) => {
    setStatusFilter(status);
    setCurrentPage(1);
    // The pending inbox pins status=PENDING — jump to the day view so the
    // clicked filter is actually applied.
    if (viewTab === 'pending') setViewTab('day');
  };

  const showConfirmDialog = (title: string, message: string, onConfirm: () => void) => {
    setConfirmDialog({ open: true, title, message, onConfirm });
  };
  const handleConfirmDialogAction = () => {
    confirmDialog.onConfirm();
    setConfirmDialog({ open: false, title: '', message: '', onConfirm: () => {} });
  };

  const handleReject = (id: string) => setRejectDialog({ id, reason: '' });
  const handleRejectSubmit = () => {
    if (!rejectDialog) return;
    rejectReservation({
      id: rejectDialog.id,
      rejectionReason: rejectDialog.reason.trim() || undefined,
    });
    setRejectDialog(null);
    setSelectedReservation(null);
  };

  const handleCancel = (id: string) => {
    showConfirmDialog(
      t('reservations:actions.cancel'),
      t('reservations:confirmDialog.cancelMessage'),
      () => {
        cancelReservation(id);
        setSelectedReservation(null);
      },
    );
  };

  const handleNoShow = (id: string) => {
    showConfirmDialog(
      t('reservations:actions.noShow'),
      t('reservations:confirmDialog.noShowMessage'),
      () => {
        noShowReservation(id);
        setSelectedReservation(null);
      },
    );
  };

  const handleConfirmAction = (id: string) => {
    confirmReservation(id);
    setSelectedReservation(null);
  };
  const handleSeatAction = (id: string) => {
    seatReservation(id);
    setSelectedReservation(null);
  };
  const handleCompleteAction = (id: string) => {
    completeReservation(id);
    setSelectedReservation(null);
  };

  const handleSaveDetails = (id: string, data: UpdateReservationDto) => {
    updateReservation({ id, data }, { onSuccess: () => setSelectedReservation(null) });
  };

  // View tabs
  const viewTabs: { value: ViewTab; label: string; badge?: number }[] = [
    { value: 'day', label: t('reservations:views.day') },
    { value: 'pending', label: t('reservations:views.pending'), badge: pendingCount },
    { value: 'upcoming', label: t('reservations:views.upcoming') },
  ];

  // Status filter tabs (day + upcoming views)
  const statusTabs: { value: StatusFilter; label: string }[] = useMemo(
    () => [
      { value: 'ALL', label: t('reservations:filters.all') },
      { value: ReservationStatus.PENDING, label: t('reservations:filters.pending') },
      { value: ReservationStatus.CONFIRMED, label: t('reservations:filters.confirmed') },
      { value: ReservationStatus.SEATED, label: t('reservations:filters.seated') },
      { value: ReservationStatus.COMPLETED, label: t('reservations:filters.completed') },
      { value: ReservationStatus.CANCELLED, label: t('reservations:filters.cancelled') },
      { value: ReservationStatus.REJECTED, label: t('reservations:filters.rejected') },
      { value: ReservationStatus.NO_SHOW, label: t('reservations:filters.noShow') },
    ],
    [t],
  );

  // Clickable stat cards
  const statCards: {
    label: string;
    value: number;
    icon: typeof CalendarDays;
    gradient: string;
    textColor: string;
    filter: StatusFilter;
  }[] = [
    {
      label: t('reservations:stats.total'),
      value: stats?.total ?? 0,
      icon: CalendarDays,
      gradient: 'bg-gradient-to-br from-primary-500 to-primary-600',
      textColor: 'text-primary-700',
      filter: 'ALL',
    },
    {
      label: t('reservations:stats.pending'),
      value: stats?.pending ?? 0,
      icon: Clock,
      gradient: 'bg-gradient-to-br from-amber-500 to-amber-600',
      textColor: 'text-amber-700',
      filter: ReservationStatus.PENDING,
    },
    {
      label: t('reservations:stats.confirmed'),
      value: stats?.confirmed ?? 0,
      icon: CheckCircle,
      gradient: 'bg-gradient-to-br from-blue-500 to-blue-600',
      textColor: 'text-blue-700',
      filter: ReservationStatus.CONFIRMED,
    },
    {
      label: t('reservations:stats.seated'),
      value: stats?.seated ?? 0,
      icon: Users,
      gradient: 'bg-gradient-to-br from-emerald-500 to-emerald-600',
      textColor: 'text-emerald-700',
      filter: ReservationStatus.SEATED,
    },
  ];

  const showDateColumn = viewTab === 'pending';

  return (
    <FeatureGate feature="reservationSystem">
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-shrink-0 flex-wrap gap-4 items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-primary-500 to-primary-600 flex items-center justify-center shadow-lg shadow-primary-500/20">
            <CalendarDays className="w-7 h-7 text-white" />
          </div>
          <div>
            <h1 className="font-heading font-bold text-slate-900 text-2xl">
              {t('reservations:title')}
            </h1>
            <p className="text-slate-500 mt-0.5">{t('reservations:description')}</p>
          </div>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 me-1.5" />
          {t('reservations:actions.newReservation')}
        </Button>
      </div>

      {/* Stat Cards (clickable filters) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          const isActive = viewTab !== 'pending' && statusFilter === stat.filter;
          return (
            <button
              key={stat.label}
              type="button"
              onClick={() => handleStatCardClick(stat.filter)}
              aria-pressed={isActive}
              className={`bg-white rounded-2xl border p-5 text-start hover:shadow-md transition-all duration-300 ${
                isActive ? 'border-primary-400 ring-2 ring-primary-500/20' : 'border-slate-200/60'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className={`w-10 h-10 rounded-xl ${stat.gradient} flex items-center justify-center shadow-lg`}>
                  <Icon className="w-5 h-5 text-white" />
                </div>
                <span className={`text-2xl font-bold ${stat.textColor}`}>{stat.value}</span>
              </div>
              <p className="text-sm text-slate-500 font-medium">{stat.label}</p>
            </button>
          );
        })}
      </div>

      {/* View Tabs */}
      <div className="flex gap-1 p-1 bg-slate-100 rounded-xl w-fit max-w-full overflow-x-auto">
        {viewTabs.map((tab) => (
          <button
            key={tab.value}
            onClick={() => handleViewChange(tab.value)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-all duration-200 ${
              viewTab === tab.value
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {tab.value === 'pending' && <Inbox className="h-4 w-4" />}
            {tab.value === 'upcoming' && <CalendarClock className="h-4 w-4" />}
            {tab.label}
            {tab.badge !== undefined && tab.badge > 0 && (
              <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-amber-400/90 text-slate-900 text-[11px] font-bold leading-none">
                {tab.badge > 99 ? '99+' : tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Day strip (Gün view) */}
      {viewTab === 'day' && (
        <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleDateChange(addDaysStr(selectedDate, -1))}
              aria-label={t('reservations:day.previousDay')}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <input
              type="date"
              aria-label={t('reservations:filters.date')}
              value={selectedDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="px-3.5 py-2 border border-slate-200 rounded-lg bg-white text-slate-900 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 hover:border-slate-300 transition-all duration-200"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleDateChange(addDaysStr(selectedDate, 1))}
              aria-label={t('reservations:day.nextDay')}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            {selectedDate !== today && (
              <Button variant="ghost" size="sm" onClick={() => handleDateChange(today)}>
                {t('reservations:day.today')}
              </Button>
            )}
          </div>

          <SearchInput value={searchInput} onChange={setSearchInput} t={t} />
        </div>
      )}

      {/* 14-day planning strip (Yaklaşan view) */}
      {viewTab === 'upcoming' && (
        <div className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {upcomingDays.map((day) => {
              const d = localDateOf(day);
              const count = upcomingCounts[day] ?? 0;
              const isSelected = upcomingDate === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleDateChange(day)}
                  className={`flex flex-col items-center min-w-[4.25rem] px-3 py-2.5 rounded-xl border transition-all duration-200 ${
                    isSelected
                      ? 'bg-primary-500 border-primary-500 text-white shadow-md'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-primary-300'
                  }`}
                >
                  <span className={`text-[11px] font-medium uppercase ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                    {d.toLocaleDateString(i18n.language, { weekday: 'short' })}
                  </span>
                  <span className="text-lg font-bold leading-tight">{d.getDate()}</span>
                  <span
                    className={`mt-0.5 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] font-bold leading-none ${
                      count > 0
                        ? isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-amber-400/90 text-slate-900'
                        : isSelected
                          ? 'text-white/60'
                          : 'text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <SearchInput value={searchInput} onChange={setSearchInput} t={t} />
          </div>
        </div>
      )}

      {/* Pending inbox: search only (status pinned) */}
      {viewTab === 'pending' && (
        <div className="flex justify-end">
          <SearchInput value={searchInput} onChange={setSearchInput} t={t} />
        </div>
      )}

      {/* Status Filter Tabs (not in the pending inbox) */}
      {viewTab !== 'pending' && (
        <div className="flex gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {statusTabs.map((tab) => (
            <button
              key={tab.value}
              onClick={() => handleStatusChange(tab.value)}
              className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-all duration-200 ${
                statusFilter === tab.value
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content */}
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : !reservations || reservations.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/60 py-16 text-center">
          <div className="mx-auto w-20 h-20 rounded-2xl bg-slate-100 flex items-center justify-center mb-4">
            {viewTab === 'pending' ? (
              <Inbox className="w-10 h-10 text-slate-400" />
            ) : (
              <CalendarDays className="w-10 h-10 text-slate-400" />
            )}
          </div>
          <h3 className="text-lg font-semibold text-slate-900">
            {viewTab === 'pending'
              ? t('reservations:pendingView.empty')
              : t('reservations:table.noReservations')}
          </h3>
          <p className="mt-2 text-sm text-slate-500 max-w-sm mx-auto">
            {viewTab === 'pending'
              ? t('reservations:pendingView.emptyDescription')
              : t('reservations:table.noReservationsDescription')}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/60 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100">
                  {showDateColumn && (
                    <th className="text-start px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      {t('reservations:table.date')}
                    </th>
                  )}
                  <th className="text-start px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t('reservations:table.time')}
                  </th>
                  <th className="text-start px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t('reservations:table.customer')}
                  </th>
                  <th className="text-start px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t('reservations:table.guests')}
                  </th>
                  <th className="text-start px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t('reservations:table.table')}
                  </th>
                  <th className="text-start px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t('reservations:table.status')}
                  </th>
                  <th className="text-end px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    {t('reservations:table.actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reservations.map((reservation) => {
                  const statusBadge = getStatusBadge(reservation.status, t);
                  return (
                    <tr
                      key={reservation.id}
                      className="hover:bg-slate-50/50 transition-colors duration-150"
                    >
                      {showDateColumn && (
                        <td className="px-6 py-4">
                          <span className="text-sm font-medium text-slate-900">
                            {localDateOf(reservation.date).toLocaleDateString(i18n.language, {
                              day: 'numeric',
                              month: 'short',
                              weekday: 'short',
                            })}
                          </span>
                        </td>
                      )}

                      {/* Time */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-slate-400" />
                          <span className="text-sm font-medium text-slate-900">
                            {formatTime24(reservation.startTime)}
                          </span>
                          <span className="text-xs text-slate-400">-</span>
                          <span className="text-sm text-slate-500">
                            {formatTime24(reservation.endTime)}
                          </span>
                        </div>
                      </td>

                      {/* Customer */}
                      <td className="px-6 py-4">
                        <div>
                          <p className="text-sm font-medium text-slate-900">
                            {reservation.customerName}
                          </p>
                          <p className="text-xs text-slate-500">{reservation.customerPhone}</p>
                        </div>
                      </td>

                      {/* Guests */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5">
                          <Users className="w-4 h-4 text-slate-400" />
                          <span className="text-sm text-slate-700">{reservation.guestCount}</span>
                        </div>
                      </td>

                      {/* Table */}
                      <td className="px-6 py-4">
                        <span className="text-sm text-slate-700">
                          {reservation.table
                            ? `${t('reservations:table.tablePrefix')} ${reservation.table.number}`
                            : t('reservations:table.unassigned')}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="px-6 py-4">
                        <Badge variant={statusBadge.variant} size="sm">
                          {statusBadge.label}
                        </Badge>
                      </td>

                      {/* Actions */}
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedReservation(reservation)}
                            title={t('reservations:actions.view')}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>

                          {reservation.status === ReservationStatus.PENDING && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-blue-600 hover:bg-blue-50 hover:text-blue-700"
                                onClick={() => confirmReservation(reservation.id)}
                                disabled={isActionPending}
                                title={t('reservations:actions.confirm')}
                              >
                                <UserCheck className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-red-500 hover:bg-red-50 hover:text-red-600"
                                onClick={() => handleReject(reservation.id)}
                                disabled={isActionPending}
                                title={t('reservations:actions.reject')}
                              >
                                <UserX className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-slate-500 hover:bg-slate-100 hover:text-slate-600"
                                onClick={() => handleCancel(reservation.id)}
                                disabled={isActionPending}
                                title={t('reservations:actions.cancel')}
                              >
                                <Ban className="h-4 w-4" />
                              </Button>
                            </>
                          )}

                          {reservation.status === ReservationStatus.CONFIRMED && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                                onClick={() => seatReservation(reservation.id)}
                                disabled={isActionPending}
                                title={t('reservations:actions.seat')}
                              >
                                <LogIn className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-slate-500 hover:bg-slate-100 hover:text-slate-600"
                                onClick={() => handleCancel(reservation.id)}
                                disabled={isActionPending}
                                title={t('reservations:actions.cancel')}
                              >
                                <Ban className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                                onClick={() => handleNoShow(reservation.id)}
                                disabled={isActionPending}
                                title={t('reservations:actions.noShow')}
                              >
                                <AlertTriangle className="h-4 w-4" />
                              </Button>
                            </>
                          )}

                          {reservation.status === ReservationStatus.SEATED && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                              onClick={() => completeReservation(reservation.id)}
                              disabled={isActionPending}
                              title={t('reservations:actions.complete')}
                            >
                              <CheckSquare className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100">
              <p className="text-sm text-slate-500">
                {t('reservations:pagination.showing', {
                  from: (meta.page - 1) * meta.limit + 1,
                  to: Math.min(meta.page * meta.limit, meta.total),
                  total: meta.total,
                })}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                {Array.from({ length: Math.min(meta.totalPages, 5) }, (_, i) => {
                  let pageNum: number;
                  if (meta.totalPages <= 5) {
                    pageNum = i + 1;
                  } else if (currentPage <= 3) {
                    pageNum = i + 1;
                  } else if (currentPage >= meta.totalPages - 2) {
                    pageNum = meta.totalPages - 4 + i;
                  } else {
                    pageNum = currentPage - 2 + i;
                  }
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${
                        currentPage === pageNum
                          ? 'bg-primary-500 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(meta.totalPages, p + 1))}
                  disabled={currentPage === meta.totalPages}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Modal */}
      {createOpen && (
        <CreateReservationModal today={today} onClose={() => setCreateOpen(false)} />
      )}

      {/* Detail / Edit Modal */}
      {selectedReservation && (
        <ReservationDetailModal
          reservation={selectedReservation}
          onClose={() => setSelectedReservation(null)}
          onSave={handleSaveDetails}
          isSaving={isUpdating}
          isActionPending={isActionPending}
          onConfirm={handleConfirmAction}
          onRejectRequest={handleReject}
          onSeat={handleSeatAction}
          onComplete={handleCompleteAction}
          onNoShow={handleNoShow}
          onCancelRequest={handleCancel}
        />
      )}

      {/* Reject dialog (reason-collecting) */}
      <Modal
        isOpen={!!rejectDialog}
        onClose={() => setRejectDialog(null)}
        title={t('reservations:rejectDialog.title')}
        size="sm"
      >
        <div className="space-y-5">
          <p className="text-sm text-slate-600">{t('reservations:confirmDialog.rejectMessage')}</p>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              {t('reservations:rejectDialog.reasonLabel')}
            </label>
            <textarea
              rows={3}
              aria-label={t('reservations:rejectDialog.reasonLabel')}
              value={rejectDialog?.reason ?? ''}
              onChange={(e) =>
                setRejectDialog((prev) => (prev ? { ...prev, reason: e.target.value } : prev))
              }
              placeholder={t('reservations:rejectDialog.reasonPlaceholder')}
              className={`${inputClass} resize-none`}
            />
          </div>
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setRejectDialog(null)}
            >
              {t('common:app.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="flex-1"
              onClick={handleRejectSubmit}
              isLoading={isRejecting}
            >
              {t('reservations:rejectDialog.submit')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirmation Dialog (cancel / no-show) */}
      <Modal
        isOpen={confirmDialog.open}
        onClose={() => setConfirmDialog({ open: false, title: '', message: '', onConfirm: () => {} })}
        title={confirmDialog.title}
        size="sm"
      >
        <div className="space-y-6">
          <p className="text-sm text-slate-600">{confirmDialog.message}</p>
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setConfirmDialog({ open: false, title: '', message: '', onConfirm: () => {} })}
            >
              {t('common:app.cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="flex-1"
              onClick={handleConfirmDialogAction}
            >
              {t('common:app.confirm')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
    </FeatureGate>
  );
};

// Shared search box (300ms debounce lives in the page state).
const SearchInput = ({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (v: string) => void;
  t: (key: string) => string;
}) => (
  <div className="relative w-full sm:w-72">
    <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
    <input
      type="text"
      placeholder={t('reservations:filters.searchPlaceholder')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full ps-9 pe-3.5 py-2 border border-slate-200 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 hover:border-slate-300 transition-all duration-200"
    />
  </div>
);

export default ReservationsPage;
