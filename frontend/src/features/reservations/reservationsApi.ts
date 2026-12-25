import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import i18n from '../../i18n/config';
import { toast } from 'sonner';
import type {
  AvailableSlot,
  Reservation,
  ReservationSettings,
  ReservationStats,
  UpdateReservationDto,
  UpdateReservationSettingsDto,
} from '../../types';
import { isLocalId } from '../../lib/offline/localOrder';

interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface ReservationListParams {
  date?: string;
  /** Inclusive range start (YYYY-MM-DD). When `date` is also given the
   *  server prefers `date` — send one OR the other, not both. */
  dateFrom?: string;
  /** Inclusive range end (YYYY-MM-DD). */
  dateTo?: string;
  status?: string;
  tableId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

/** Staff-side create payload (POST /reservations). Distinct from the
 *  public CreateReservationDto: staff pick a `source` and can auto-seat a
 *  walk-in. `endTime` is optional — the server defaults it to
 *  `startTime + settings.defaultDuration`. */
/** The refusals a host can act on, which the server words in English. */
const STAFF_ERRORS: [string, string][] = [
  ['no free table', 'reservations:errors.noFreeTable'],
  ['already reserved', 'reservations:errors.tableTaken'],
  ['not free right now', 'reservations:errors.tableBusy'],
  ['no table can seat', 'reservations:errors.partyTooBig'],
  ['table capacity', 'reservations:errors.tableTooSmall'],
  ['after start time', 'reservations:errors.endBeforeStart'],
  ['fully booked', 'reservations:errors.slotFull'],
  ['already have a reservation', 'reservations:errors.duplicate'],
  ['already updated', 'reservations:errors.stale'],
];

export function staffErrorMessage(error: unknown): string {
  const message = getApiErrorMessage(error, i18n.t('common:notifications.operationFailed'));
  const known = STAFF_ERRORS.find(([text]) => message.toLowerCase().includes(text));
  return known ? i18n.t(known[1]) : message;
}

export interface CreateStaffReservationDto {
  date: string;
  startTime: string;
  endTime?: string;
  guestCount: number;
  /** Optional for a walk-in. */
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  notes?: string;
  adminNotes?: string;
  tableId?: string;
  branchId?: string;
  source: 'PHONE' | 'WALKIN';
  autoSeat?: boolean;
}

// Reservation queries
export const useReservations = (params?: ReservationListParams, options?: { enabled?: boolean }) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<PaginatedResponse<Reservation>>({
    queryKey: ['reservations', params, branchId],
    queryFn: async () => {
      const response = await api.get('/reservations', { params });
      return response.data;
    },
    enabled: options?.enabled ?? true,
  });
};

/**
 * Badge count for the sidebar + Bekleyenler tab: PENDING rows dated today
 * or later (server UTC-anchors the day). Nested under the ['reservations']
 * key prefix so any list/stat invalidation (local mutations OR the
 * reservation socket) refreshes it for free; the 60s poll is a fallback for
 * a dropped socket. */
export const usePendingReservationCount = (options?: { enabled?: boolean }) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<{ count: number }>({
    queryKey: ['reservations', 'pending-count', branchId],
    queryFn: async () => {
      const response = await api.get('/reservations/pending-count');
      return response.data;
    },
    enabled: options?.enabled ?? true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
  });
};

export const useReservation = (id: string) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<Reservation>({
    queryKey: ['reservations', id, branchId],
    queryFn: async () => {
      const response = await api.get(`/reservations/${id}`);
      return response.data;
    },
    enabled: !!id,
  });
};

export const useReservationStats = (date?: string) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<ReservationStats>({
    queryKey: ['reservationStats', date, branchId],
    queryFn: async () => {
      const response = await api.get('/reservations/stats', { params: { date } });
      return response.data;
    },
  });
};

// Reservation mutations
/** Free start times for staff, who are not held to the notice guests must give. */
export const useStaffSlots = (date: string, guestCount: number, enabled: boolean) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<AvailableSlot[]>({
    queryKey: ['reservations', 'staffSlots', date, guestCount, branchId],
    queryFn: async () => {
      const response = await api.get('/reservations/available-slots', { params: { date, guestCount } });
      return response.data;
    },
    enabled: enabled && !!date && guestCount > 0,
  });
};

export const useCreateReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateStaffReservationDto) => {
      const response = await api.post('/reservations', data);
      return response.data as Reservation;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // A WALKIN with autoSeat immediately flips its table → OCCUPIED, so
      // the floor plan / POS need the fresh table state; harmless for a
      // plain PHONE create.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.created'));
    },
    onError: (error: any) => {
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useUpdateReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: UpdateReservationDto }) => {
      const response = await api.patch(`/reservations/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      toast.success(i18n.t('reservations:notifications.updated'));
    },
    onError: (error: any) => {
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useConfirmReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.patch(`/reservations/${id}/confirm`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // confirm flips the reservation to CONFIRMED — table status
      // doesn't move yet, but GET /tables annotates each row with
      // `upcomingReservation` based on the reservation list, so the
      // floor plan badge needs a fresh read.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.confirmed'));
    },
    onError: (error: any) => {
      // 4xx on a lifecycle transition usually means the row already
      // moved (another terminal confirmed/cancelled it) — refetch so
      // the floor plan and reservation list reflect reality.
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useRejectReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, rejectionReason }: { id: string; rejectionReason?: string }) => {
      const response = await api.patch(`/reservations/${id}/reject`, { rejectionReason });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // reject releases any auto-hold on the table (lifecycle hook in
      // ReservationsService.reject), so the floor plan / POS need
      // fresh table state.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.rejected'));
    },
    onError: (error: any) => {
      // Same conflict-class refetch as confirm; covers "already
      // rejected by another terminal" 409s.
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useSeatReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    // An id seats the party at its planned table; `tableId` somewhere else.
    mutationFn: async (target: string | { id: string; tableId?: string }) => {
      const { id, tableId } = typeof target === 'string' ? { id: target, tableId: undefined } : target;
      const response = tableId
        ? await api.patch(`/reservations/${id}/seat`, { tableId })
        : await api.patch(`/reservations/${id}/seat`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // seat flips the table → OCCUPIED in lock step with the
      // reservation row; the POS reservation modal expects this
      // invalidation so the just-seated table appears OCCUPIED on the
      // next render (otherwise the stale cache still shows RESERVED
      // and the modal would re-open on a re-click).
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.seated'));
    },
    onError: (error: any) => {
      // 404 (reservation gone) and 409 (already SEATED/COMPLETED, or
      // table state mismatch) almost always mean our local cache is
      // stale — refetch so the caller sees the real state instead of
      // looping on the same error. Cheap: ['tables'] is a single
      // tenant-scoped list.
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useCompleteReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.patch(`/reservations/${id}/complete`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // complete frees the table → AVAILABLE.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.completed'));
    },
    onError: (error: any) => {
      // 409 if the reservation moved off SEATED before complete
      // landed — refetch so the user sees current state.
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useNoShowReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.patch(`/reservations/${id}/no-show`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // no-show releases the auto-hold and clears the upcoming-reservation
      // annotation — tables list needs the fresh state.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.noShow'));
    },
    onError: (error: any) => {
      // Same conflict-class refetch; another terminal may have
      // already marked the row or the guest may have arrived.
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useCancelReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.patch(`/reservations/${id}/cancel`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      // cancel releases the auto-hold (lifecycle hook in
      // ReservationsService.cancel) — refresh tables so the formerly
      // RESERVED row drops back to AVAILABLE on the floor plan.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('reservations:notifications.cancelled'));
    },
    onError: (error: any) => {
      // 409 if the reservation can no longer be cancelled (already
      // SEATED/COMPLETED). Refetch so the user sees the final state.
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useDeleteReservation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/reservations/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      toast.success(i18n.t('reservations:notifications.deleted'));
    },
    onError: (error: any) => {
      toast.error(staffErrorMessage(error));
    },
  });
};

// Settings
export const useReservationSettings = (options?: { enabled?: boolean }) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<ReservationSettings>({
    queryKey: ['reservationSettings', branchId],
    queryFn: async () => {
      const response = await api.get('/reservations/settings/current');
      return response.data;
    },
    enabled: options?.enabled ?? true,
  });
};

export const useUpdateReservationSettings = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: UpdateReservationSettingsDto) => {
      const response = await api.patch('/reservations/settings/current', data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reservationSettings'] });
    },
  });
};

// ── Deposit (kapora) ────────────────────────────────────────────────────

export interface TakeDepositInput {
  id: string;
  amount: number;
  method: 'CASH' | 'CARD';
  note?: string;
}

const invalidateDepositViews = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: ['reservations'] });
  queryClient.invalidateQueries({ queryKey: ['reservation'] });
};

export const useTakeReservationDeposit = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...body }: TakeDepositInput) => {
      const response = await api.post<Reservation>(`/reservations/${id}/deposit`, body);
      return response.data;
    },
    onSuccess: () => {
      invalidateDepositViews(queryClient);
      toast.success(i18n.t('reservations:deposit.taken'));
    },
    onError: (error: any) => {
      invalidateDepositViews(queryClient);
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useRefundReservationDeposit = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason?: string }) => {
      const response = await api.post<{ reservation: Reservation; refundedAmount: string }>(
        `/reservations/${id}/deposit/refund`,
        { reason },
      );
      return response.data;
    },
    onSuccess: () => {
      invalidateDepositViews(queryClient);
      toast.success(i18n.t('reservations:deposit.refunded'));
    },
    onError: (error: any) => {
      invalidateDepositViews(queryClient);
      toast.error(staffErrorMessage(error));
    },
  });
};

export const useForfeitReservationDeposit = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post<Reservation>(`/reservations/${id}/deposit/forfeit`);
      return response.data;
    },
    onSuccess: () => {
      invalidateDepositViews(queryClient);
      toast.success(i18n.t('reservations:deposit.forfeited'));
    },
    onError: (error: any) => {
      invalidateDepositViews(queryClient);
      toast.error(staffErrorMessage(error));
    },
  });
};

export interface DepositCandidate {
  id: string;
  reservationNumber: string;
  customerName: string;
  customerPhone?: string | null;
  date: string;
  startTime: string;
  guestCount: number;
  tableId?: string | null;
  status: string;
  depositAmount: string | number;
  depositMethod: 'CASH' | 'CARD';
  sameTable: boolean;
}

/** Held deposits usable on this order (same-table ones first). */
export const useDepositCandidates = (orderId: string | null | undefined, enabled = true) =>
  useQuery({
    queryKey: ['depositCandidates', orderId],
    queryFn: async () => {
      const response = await api.get<DepositCandidate[]>(
        `/orders/${orderId}/payments/deposit-candidates`,
      );
      return response.data;
    },
    // An order still waiting on this device is unknown to the server.
    enabled: !!orderId && !isLocalId(orderId) && enabled,
    staleTime: 10_000,
  });

export interface ApplyDepositResult {
  orderFullyPaid: boolean;
  appliedAmount: string;
  leftoverToRefund: string;
}

export const useApplyReservationDeposit = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ orderId, reservationId }: { orderId: string; reservationId: string }) => {
      const response = await api.post<ApplyDepositResult>(`/orders/${orderId}/payments/deposit`, {
        reservationId,
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['depositCandidates'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      invalidateDepositViews(queryClient);
    },
    onError: (error: any) => {
      queryClient.invalidateQueries({ queryKey: ['depositCandidates'] });
      toast.error(staffErrorMessage(error));
    },
  });
};
