import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Copy, ExternalLink, Plus, Search } from 'lucide-react';
import {
  useCancelReservation,
  useCompleteReservation,
  useConfirmReservation,
  useNoShowReservation,
  usePendingReservationCount,
  useRejectReservation,
  useReservations,
  useReservationSettings,
  useSeatReservation,
} from '../../features/reservations/reservationsApi';
import { useReservationsSocket } from '../../features/reservations/useReservationsSocket';
import { CreateReservationDialog } from '../../features/reservations/admin/CreateReservationDialog';
import { DayStrip, STRIP_DAYS } from '../../features/reservations/admin/DayStrip';
import { fieldClass, isInactive, labelClass, plannedTableIsFree, sortForDay } from '../../features/reservations/admin/model';
import { ReservationDetailDialog } from '../../features/reservations/admin/ReservationDetailDialog';
import { ReservationRow, type RowHandlers } from '../../features/reservations/admin/ReservationRow';
import { SeatDialog } from '../../features/reservations/admin/SeatDialog';
import { addDays, formatDay, localToday } from '../../features/reservations/public/days';
import { useTables } from '../../features/tables/tablesApi';
import { useAuthStore } from '../../store/authStore';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import type { Reservation } from '../../types';
import { ReservationStatus } from '../../types';
import { publicOrigin } from '../../lib/env';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Spinner from '../../components/ui/Spinner';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageActions, PageTitle } from '../../components/layout/PageTitle';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import FeatureGate from '../../components/subscriptions/FeatureGate';

type View = 'days' | 'pending';

/** Each filter and the statuses under it; a guest who fell through is one group. */
const FILTERS = [
  { key: 'pending', statuses: [ReservationStatus.PENDING] },
  { key: 'confirmed', statuses: [ReservationStatus.CONFIRMED] },
  { key: 'seated', statuses: [ReservationStatus.SEATED] },
  { key: 'completed', statuses: [ReservationStatus.COMPLETED] },
  {
    key: 'fellThrough',
    statuses: [ReservationStatus.CANCELLED, ReservationStatus.REJECTED, ReservationStatus.NO_SHOW],
  },
] as const;
type FilterKey = 'all' | (typeof FILTERS)[number]['key'];

type Dialog =
  | { kind: 'create' }
  | { kind: 'detail' | 'seat' | 'reject' | 'cancel' | 'noShow'; reservation: Reservation };

/** The restaurant's own calendar day, turned over at midnight on an open screen. */
function useToday(): string {
  const [today, setToday] = useState(() => localToday());
  useEffect(() => {
    const timer = setInterval(() => setToday(localToday()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return today;
}

const ReservationsPage = () => {
  const { t, i18n } = useTranslation(['reservations', 'common']);
  const today = useToday();
  const user = useAuthStore((s) => s.user);
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const branchId = useBranchScopeStore((s) => s.branchId) ?? undefined;
  useReservationsSocket();

  const [view, setView] = useState<View>('days');
  const [day, setDay] = useState(today);
  const [stripStart, setStripStart] = useState(today);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  // The days on the strip come in one go: the counts and every day's list are
  // there at once. A search looks past them, at everything from today on.
  const strip = useReservations({
    dateFrom: stripStart,
    dateTo: addDays(stripStart, STRIP_DAYS - 1),
    limit: 500,
  });
  const inbox = useReservations(
    { dateFrom: today, status: ReservationStatus.PENDING, limit: 100 },
    { enabled: view === 'pending' },
  );
  const found = useReservations({ dateFrom: today, search, limit: 100 }, { enabled: search.length > 0 });
  const { data: pending } = usePendingReservationCount();
  const { data: settings } = useReservationSettings({ enabled: canManage });
  const { data: tables = [] } = useTables();

  const confirm = useConfirmReservation();
  const reject = useRejectReservation();
  const seat = useSeatReservation();
  const complete = useCompleteReservation();
  const noShow = useNoShowReservation();
  const cancel = useCancelReservation();
  const busy = [confirm, reject, seat, complete, noShow, cancel].some((m) => m.isPending);

  const stripRows = useMemo(() => strip.data?.data ?? [], [strip.data]);
  const counts = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const r of stripRows) {
      if (isInactive(r)) continue;
      const key = r.date.slice(0, 10);
      byDay.set(key, (byDay.get(key) ?? 0) + 1);
    }
    return byDay;
  }, [stripRows]);
  const dayRows = useMemo(
    () => sortForDay(stripRows.filter((r) => r.date.slice(0, 10) === day)),
    [stripRows, day],
  );

  const searching = search.length > 0;
  const source = searching ? found : view === 'pending' ? inbox : strip;
  const listed = searching ? (found.data?.data ?? []) : view === 'pending' ? (inbox.data?.data ?? []) : dayRows;
  const filters = FILTERS.map((f) => ({
    ...f,
    count: dayRows.filter((r) => (f.statuses as readonly string[]).includes(r.status)).length,
  })).filter((f) => f.count > 0);
  const activeFilter = !searching && view === 'days' ? filters.find((f) => f.key === filter) : undefined;
  const rows = activeFilter
    ? listed.filter((r) => (activeFilter.statuses as readonly string[]).includes(r.status))
    : listed;
  const expected = dayRows.filter((r) => !isInactive(r));

  const close = () => setDialog(null);
  const openView = (next: View) => {
    setView(next);
    setSearchText('');
    setSearch('');
  };
  const showDay = (next: string) => {
    if (!next) return;
    openView('days');
    setFilter('all');
    setDay(next);
    if (next < stripStart || next > addDays(stripStart, STRIP_DAYS - 1)) setStripStart(next);
  };
  const moveStrip = (days: number) => {
    setStripStart(addDays(stripStart, days));
    setDay(addDays(day, days));
    setFilter('all');
  };

  const handlers: RowHandlers = {
    onOpen: (reservation) => setDialog({ kind: 'detail', reservation }),
    onConfirm: (r) => confirm.mutate(r.id),
    onReject: (reservation) => {
      setReason('');
      setDialog({ kind: 'reject', reservation });
    },
    onSeat: (reservation) =>
      plannedTableIsFree(reservation, tables)
        ? seat.mutate(reservation.id)
        : setDialog({ kind: 'seat', reservation }),
    onSeatElsewhere: (reservation) => setDialog({ kind: 'seat', reservation }),
    onComplete: (r) => complete.mutate(r.id),
    onNoShow: (reservation) => setDialog({ kind: 'noShow', reservation }),
    onCancel: (reservation) => setDialog({ kind: 'cancel', reservation }),
  };

  const guestPage = `${publicOrigin()}${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}/reserve/${tenantId}`;
  const copyGuestPage = async () => {
    try {
      await navigator.clipboard.writeText(guestPage);
      toast.success(t('settings.linkCopied'));
    } catch {
      toast.error(t('settings.copyFailed'));
    }
  };

  const target = dialog && dialog.kind !== 'create' ? dialog.reservation : null;
  const pendingCount = pending?.count ?? 0;

  return (
    <FeatureGate feature="reservationSystem">
      <div className="space-y-4">
        <PageTitle>{t('title')}</PageTitle>
        <PageActions>
          {tenantId && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="w-full max-md:px-3">{t('guestPage.title')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="min-w-[13rem] max-md:left-0 max-md:right-auto">
                <DropdownMenuItem className="min-h-11 gap-2" onClick={() => window.open(guestPage, '_blank', 'noopener')}>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  {t('guestPage.open')}
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-11 gap-2" onClick={copyGuestPage}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  {t('guestPage.copy')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canManage && (
            <Button className="max-md:px-3" onClick={() => setDialog({ kind: 'create' })} data-testid="new-reservation-btn">
              <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
              {t('create.button')}
            </Button>
          )}
        </PageActions>

        {canManage && settings && !settings.isEnabled && (
          <p className="rounded-xl bg-amber-100 px-4 py-3 text-amber-900">{t('disabledNotice')}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="tab-strip">
            <button
              type="button"
              data-testid="viewtab-days"
              className={`tab ${view === 'days' ? 'tab-on' : ''}`}
              onClick={() => openView('days')}
            >
              {t('views.days')}
            </button>
            <button
              type="button"
              data-testid="viewtab-pending"
              className={`tab ${view === 'pending' ? 'tab-on' : ''}`}
              onClick={() => openView('pending')}
            >
              {t('views.pending')}
              {pendingCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-chip bg-amber-300 px-1.5 text-xs font-semibold text-slate-900">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              type="search"
              aria-label={t('filters.searchPlaceholder')}
              placeholder={t('filters.searchPlaceholder')}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="search-pill ps-10"
            />
          </div>
        </div>

        {!searching && view === 'days' && (
          <>
            <DayStrip start={stripStart} today={today} value={day} counts={counts} onChange={showDay} onMove={moveStrip} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="whitespace-nowrap text-lg font-semibold text-slate-900">
                {formatDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}
                <span className="block text-base font-normal text-slate-500 sm:ms-3 sm:inline">
                  {t('day.expected', {
                    bookings: expected.length,
                    guests: expected.reduce((sum, r) => sum + r.guestCount, 0),
                  })}
                </span>
              </h2>
              <div className="flex shrink-0 items-center gap-2">
                {day !== today && (
                  <Button variant="ghost" onClick={() => showDay(today)}>
                    {t('day.backToToday')}
                  </Button>
                )}
                <input
                  type="date"
                  value={day}
                  onChange={(e) => showDay(e.target.value)}
                  aria-label={t('filters.date')}
                  className="search-pill w-auto"
                />
              </div>
            </div>
            {filters.length > 1 && (
              <div className="tab-strip">
                <button
                  type="button"
                  aria-pressed={!activeFilter}
                  className={`tab ${!activeFilter ? 'tab-on' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  {t('filters.all')} <span className="tabular-nums">{dayRows.length}</span>
                </button>
                {filters.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={activeFilter?.key === f.key}
                    className={`tab ${activeFilter?.key === f.key ? 'tab-on' : ''}`}
                    onClick={() => setFilter(f.key)}
                  >
                    {t(`filters.${f.key}`)} <span className="tabular-nums">{f.count}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {source.isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title={searching ? t('search.empty') : view === 'pending' ? t('pending.empty') : t('upcoming.empty')}
            description={
              searching
                ? t('search.emptyDescription')
                : view === 'pending'
                  ? t('pending.emptyDescription')
                  : t('upcoming.emptyDescription')
            }
          />
        ) : (
          // No overflow clip: the last row's menu opens past the sheet.
          <ul className="sheet divide-y divide-slate-100">
            {rows.map((r) => (
              <ReservationRow
                key={r.id}
                reservation={r}
                today={today}
                canManage={canManage}
                showDate={searching || view === 'pending'}
                busy={busy}
                handlers={handlers}
              />
            ))}
          </ul>
        )}

        {dialog?.kind === 'create' && (
          <CreateReservationDialog
            initialDate={day}
            today={today}
            tenantId={tenantId}
            branchId={branchId}
            tables={tables}
            defaultDuration={settings?.defaultDuration ?? 90}
            onClose={close}
            onCreated={(date) => {
              close();
              showDay(date);
            }}
          />
        )}
        {dialog?.kind === 'detail' && target && (
          <ReservationDetailDialog
            reservation={target}
            tenantId={tenantId}
            branchId={branchId}
            tables={tables}
            canManage={canManage}
            onClose={close}
            onSaved={(date) => {
              close();
              if (view === 'days' && !searching) showDay(date);
            }}
          />
        )}
        {dialog?.kind === 'seat' && target && (
          <SeatDialog
            reservation={target}
            tables={tables}
            isSeating={seat.isPending}
            onClose={close}
            onSeat={(tableId) => seat.mutate({ id: target.id, tableId }, { onSuccess: close })}
          />
        )}
        <Modal isOpen={dialog?.kind === 'reject'} onClose={close} title={t('reject.title')} size="sm">
          <div className="space-y-5">
            <div>
              <label htmlFor="reject-reason" className={labelClass}>
                {t('reject.reasonLabel')}
              </label>
              <textarea
                id="reject-reason"
                rows={3}
                value={reason}
                placeholder={t('reject.reasonPlaceholder')}
                onChange={(e) => setReason(e.target.value)}
                className={fieldClass}
              />
            </div>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={close}>
                {t('confirmDialog.keep')}
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                data-testid="reject-submit"
                isLoading={reject.isPending}
                onClick={() =>
                  target &&
                  reject.mutate(
                    { id: target.id, rejectionReason: reason.trim() || undefined },
                    { onSuccess: close },
                  )
                }
              >
                {t('reject.submit')}
              </Button>
            </div>
          </div>
        </Modal>
        <Modal
          isOpen={dialog?.kind === 'cancel' || dialog?.kind === 'noShow'}
          onClose={close}
          title={dialog?.kind === 'noShow' ? t('confirmDialog.noShowTitle') : t('confirmDialog.cancelTitle')}
          size="sm"
        >
          <div className="space-y-5">
            <p className="text-slate-600">
              {dialog?.kind === 'noShow'
                ? t('confirmDialog.noShowMessage', { name: target?.customerName })
                : t('confirmDialog.cancelMessage', { name: target?.customerName })}
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={close}>
                {t('confirmDialog.keep')}
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                data-testid="confirm-action"
                isLoading={cancel.isPending || noShow.isPending}
                onClick={() =>
                  target &&
                  (dialog?.kind === 'noShow' ? noShow : cancel).mutate(target.id, { onSuccess: close })
                }
              >
                {dialog?.kind === 'noShow' ? t('actions.markNoShow') : t('confirmDialog.cancelYes')}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </FeatureGate>
  );
};

export default ReservationsPage;
