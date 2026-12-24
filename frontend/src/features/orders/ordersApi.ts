import { useMutation, useQueries, useQuery, useQueryClient, keepPreviousData, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { isOfflineError } from '../../lib/offline/offlineError';
import { isLocalId } from '../../lib/offline/localOrder';
import { useOutboxStore } from '../../lib/offline/outbox';
import {
  POS_WRITE_TIMEOUT_MS,
  queueCreateOrder,
  queueCreatePayment,
  queueUpdateOrder,
  splitOfflineExtras,
  type OfflineOrderExtras,
} from '../offline/offlineWrites';
import {
  Order,
  CreateOrderDto,
  UpdateOrderDto,
  UpdateOrderStatusDto,
  CreatePaymentDto,
  Payment,
  OrderFilters,
  WaiterRequest,
  BillRequest,
  SplitBillDto,
  GroupBillSummary,
  PayItemsDto,
  PayItemsResponse,
  PayableItemsSummary,
} from '../../types';

// Opt-in tuning for the orders list. Used by the Kitchen Display board so it
// can (a) keep the last-known orders on screen across refetches/errors and
// (b) engage a polling fallback when its realtime socket drops. Defaults keep
// every existing caller's behavior identical (no polling, no placeholder).
export interface UseOrdersOptions {
  /** ms between background refetches, or false to disable polling. */
  refetchInterval?: number | false;
  /** Retain the previous query result while a new fetch is in flight. */
  keepPreviousData?: boolean;
  /** Skip fetching (and polling) while false — e.g. a closed slide-over. */
  enabled?: boolean;
  /** ms a cached answer counts as fresh; 0 refetches whenever it is opened. */
  staleTime?: number;
}

export const useOrders = (filters?: OrderFilters, options?: UseOrdersOptions) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['orders', filters, branchId],
    queryFn: async (): Promise<Order[]> => {
      const response = await api.get<Order[]>('/orders', { params: filters });
      return response.data;
    },
    enabled: options?.enabled ?? true,
    ...(options?.staleTime !== undefined ? { staleTime: options.staleTime } : {}),
    refetchInterval: options?.refetchInterval ?? false,
    placeholderData: options?.keepPreviousData ? keepPreviousData : undefined,
  });
};

/**
 * What the kitchen has to cook in its branch. Its own address: a kitchen
 * account may not read the orders list, which carries the payments.
 */
export const useKitchenOrders = (options?: Pick<UseOrdersOptions, 'refetchInterval'>) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['orders', 'kitchen', branchId],
    queryFn: async (): Promise<Order[]> => (await api.get<Order[]>('/kds/orders')).data,
    refetchInterval: options?.refetchInterval ?? false,
    placeholderData: keepPreviousData,
  });
};

export const useOrder = (id: string) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['orders', id, branchId],
    queryFn: async (): Promise<Order> => {
      const response = await api.get(`/orders/${id}`);
      return response.data;
    },
    enabled: !!id,
  });
};

/**
 * Put the server's answer to a save into every order list that holds the bill,
 * so the amount due on screen is the new one before the lists are refetched.
 * A refetch that was already running would bring the old bill back: stop it.
 */
async function writeSavedOrder(queryClient: QueryClient, saved: Order) {
  if (!saved?.id || (saved as { isOffline?: boolean }).isOffline) return;
  await queryClient.cancelQueries({ queryKey: ['orders'] });
  queryClient.setQueriesData<unknown>({ queryKey: ['orders'] }, (old: unknown) => {
    if (Array.isArray(old)) {
      return (old as Order[]).some((o) => o?.id === saved.id)
        ? (old as Order[]).map((o) => (o?.id === saved.id ? { ...o, ...saved } : o))
        : old;
    }
    return (old as Order | undefined)?.id === saved.id ? { ...(old as Order), ...saved } : old;
  });
}

/** Everything on screen that depends on what was paid. */
function invalidateBills(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['orders'], refetchType: 'all' });
  for (const key of ['payments', 'tables', 'tableGroup', 'groupBillSummary', 'payableItems']) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}

export const useCreateOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // Offline POS: run even when the browser reports no network, so the
    // request fails fast and lands in the offline outbox instead of being
    // paused by React Query until the connection returns.
    networkMode: 'always',
    // `offlineLines` is passed only by the POS: with it, an order that
    // cannot reach the server is kept in the offline outbox and replayed.
    mutationFn: async (data: CreateOrderDto & OfflineOrderExtras): Promise<Order> => {
      const { extras, body } = splitOfflineExtras(data);
      if (!extras.offlineLines) {
        const response = await api.post('/orders', body);
        return response.data;
      }
      try {
        const response = await api.post('/orders', body, { timeout: POS_WRITE_TIMEOUT_MS });
        return response.data;
      } catch (error) {
        if (!isOfflineError(error)) throw error;
        return queueCreateOrder(
          body as Record<string, unknown>,
          extras,
          useBranchScopeStore.getState().branchId,
        ) as unknown as Order;
      }
    },
    onSuccess: (order) => {
      // Invalidate all order queries (including filtered ones)
      queryClient.invalidateQueries({ 
        queryKey: ['orders'],
        refetchType: 'all' 
      });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      if (!(order as { isOffline?: boolean })?.isOffline) {
        toast.success(i18n.t('pos:orderCreated'));
      }
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:orderCreateFailed')));
    },
  });
};

export const useUpdateOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // Offline POS: run even when the browser reports no network, so the
    // request fails fast and lands in the offline outbox instead of being
    // paused by React Query until the connection returns.
    networkMode: 'always',
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: UpdateOrderDto & OfflineOrderExtras;
    }): Promise<Order> => {
      const { extras, body } = splitOfflineExtras(data);
      if (!extras.offlineLines) {
        const response = await api.patch(`/orders/${id}`, body);
        return response.data;
      }
      const branchId = useBranchScopeStore.getState().branchId;
      const resolvedId = useOutboxStore.getState().resolve(id);
      // An order taken offline that has not been sent yet: edit it locally.
      if (isLocalId(resolvedId)) {
        return queueUpdateOrder(id, body as Record<string, unknown>, extras, branchId, queryClient) as unknown as Order;
      }
      try {
        const response = await api.patch(`/orders/${resolvedId}`, body, { timeout: POS_WRITE_TIMEOUT_MS });
        return response.data;
      } catch (error) {
        if (!isOfflineError(error)) throw error;
        return queueUpdateOrder(resolvedId, body as Record<string, unknown>, extras, branchId, queryClient) as unknown as Order;
      }
    },
    onSuccess: async (order) => {
      await writeSavedOrder(queryClient, order);
      // Invalidate all order queries (including filtered ones)
      queryClient.invalidateQueries({ 
        queryKey: ['orders'],
        refetchType: 'all' 
      });
      queryClient.invalidateQueries({ queryKey: ['payableItems'] });
      queryClient.invalidateQueries({ queryKey: ['groupBillSummary'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      if (!(order as { isOffline?: boolean })?.isOffline) {
        toast.success(i18n.t('pos:orderUpdated'));
      }
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:orderUpdateFailed')));
    },
  });
};

/**
 * Marş: send held lines to the kitchen — every held line, or one course.
 * The server prints a kitchen ticket with only those lines.
 */
export const useFireHeldItems = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, course }: { id: string; course?: number }): Promise<Order> => {
      const response = await api.post(`/orders/${id}/fire`, course ? { course } : {});
      return response.data;
    },
    onSuccess: async (order) => {
      await writeSavedOrder(queryClient, order);
      queryClient.invalidateQueries({ queryKey: ['orders'], refetchType: 'all' });
      toast.success(i18n.t('pos:hold.fired'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:hold.fireFailed')));
    },
  });
};

export const useUpdateOrderStatus = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: UpdateOrderStatusDto;
    }): Promise<Order> => {
      // Use KDS endpoint for real-time updates with WebSocket emission
      const response = await api.patch(`/kds/orders/${id}/status`, data);
      return response.data;
    },
    onSuccess: () => {
      // Invalidate all order queries (including filtered ones)
      queryClient.invalidateQueries({ 
        queryKey: ['orders'],
        refetchType: 'all' 
      });
      toast.success(i18n.t('pos:orderUpdated'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:orderUpdateFailed')));
    },
  });
};

export const useCancelOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string): Promise<Order> => {
      const response = await api.patch(`/orders/${id}/status`, { status: 'CANCELLED' });
      return response.data;
    },
    onSuccess: () => {
      // Invalidate all order queries (including filtered ones)
      queryClient.invalidateQueries({ 
        queryKey: ['orders'],
        refetchType: 'all' 
      });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('pos:orderCancelled'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:orderCancelFailed')));
    },
  });
};

export const useCancelKdsOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string): Promise<Order> => {
      // Use KDS-specific cancel endpoint with WebSocket emission
      const response = await api.patch(`/kds/orders/${id}/cancel`);
      return response.data;
    },
    onSuccess: () => {
      // Invalidate all order queries (including filtered ones)
      queryClient.invalidateQueries({ 
        queryKey: ['orders'],
        refetchType: 'all' 
      });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('pos:orderCancelled'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:orderCancelFailed')));
    },
  });
};

class PartialPaymentOfflineError extends Error {}

export const useCreatePayment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // Offline POS: run even when the browser reports no network, so the
    // request fails fast and lands in the offline outbox instead of being
    // paused by React Query until the connection returns.
    networkMode: 'always',
    mutationFn: async ({
      partial = false,
      ...data
    }: CreatePaymentDto & {
      /** Leaves part of the bill open. Never queued: offline, the till counts a queued payment as the whole bill. */
      partial?: boolean;
    }): Promise<Payment> => {
      const { orderId, ...paymentData } = data;
      // Generate a stable client-side idempotency key per submit. If the
      // network blips and the user (or React-Query retry) re-fires this
      // mutation, the backend's partial unique index on
      // payments(orderId, idempotencyKey) returns the original payment
      // instead of duplicating it. The client controls the key so the
      // dedupe extends to the wire layer, not just to the DB write.
      const body = {
        ...paymentData,
        idempotencyKey: paymentData.idempotencyKey ?? crypto.randomUUID(),
      };
      // Offline POS: a payment on an order still waiting in the outbox goes
      // to the outbox too; a payment that cannot reach the server is queued
      // and replayed with the same idempotency key.
      const branchId = useBranchScopeStore.getState().branchId;
      const resolvedId = useOutboxStore.getState().resolve(orderId);
      if (isLocalId(resolvedId)) {
        if (partial) throw new PartialPaymentOfflineError();
        return queueCreatePayment(orderId, body, branchId, queryClient) as unknown as Payment;
      }
      try {
        const response = await api.post(`/orders/${resolvedId}/payments`, body, {
          timeout: POS_WRITE_TIMEOUT_MS,
        });
        return response.data;
      } catch (error) {
        if (!isOfflineError(error)) throw error;
        if (partial) throw new PartialPaymentOfflineError();
        return queueCreatePayment(resolvedId, body, branchId, queryClient) as unknown as Payment;
      }
    },
    onSuccess: (payment, variables) => {
      if ((payment as { isOffline?: boolean })?.isOffline) {
        // The lists can not be refetched now; a bill paid in full has to
        // leave the screen all the same.
        const paidId = useOutboxStore.getState().resolve(variables.orderId);
        queryClient.setQueriesData<unknown>({ queryKey: ['orders'] }, (old: unknown) =>
          Array.isArray(old) ? (old as Order[]).filter((o) => o?.id !== paidId) : old,
        );
      }
      invalidateBills(queryClient);
      // Invalidate customer queries since payment may link to customer
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer'] });
      if (!(payment as { isOffline?: boolean })?.isOffline) {
        toast.success(i18n.t('pos:paymentRecorded'));
      }
    },
    onError: (error: any) => {
      toast.error(
        error instanceof PartialPaymentOfflineError
          ? i18n.t('pos:payment.mealCard.offlinePartial')
          : getApiErrorMessage(error, i18n.t('pos:paymentRecordFailed')),
      );
    },
  });
};

// ========================================
// SPLIT BILL
// ========================================

export const useSplitBill = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: SplitBillDto & { orderId: string }) => {
      const { orderId, ...body } = data;
      // Batch-level key so a retried split-bill submit recovers the
      // exact prior payment set. Backend derives per-entry keys as
      // `${batchKey}:${index}` (or honors explicit per-entry keys).
      const bodyWithKey = {
        ...body,
        idempotencyKey: body.idempotencyKey ?? crypto.randomUUID(),
      };
      const response = await api.post(
        `/orders/${orderId}/payments/split`,
        bodyWithKey,
      );
      return response.data;
    },
    onSuccess: () => {
      invalidateBills(queryClient);
      toast.success(i18n.t('pos:billSplit.splitSuccess'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:billSplit.splitFailed')));
    },
  });
};

export const useGroupBillSummary = (groupId: string | null) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['groupBillSummary', groupId, branchId],
    queryFn: async (): Promise<GroupBillSummary> => {
      const response = await api.get(`/orders/group-bill-summary/${groupId}`);
      return response.data;
    },
    enabled: !!groupId,
  });
};

/** Close a bill that has nothing left to pay (all ikram, or fully discounted). */
export const useCloseOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (orderId: string): Promise<{ orderFullyPaid: boolean }> => {
      const response = await api.post(`/orders/${orderId}/payments/close`);
      return response.data;
    },
    onSuccess: () => {
      invalidateBills(queryClient);
      toast.success(i18n.t('pos:bills.closed'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:bills.closeFailed')));
    },
  });
};

/** Take one payment back (manager). */
export const useRefundPayment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      orderId,
      paymentId,
      ...body
    }: {
      orderId: string;
      paymentId: string;
      reason?: string;
      reopen: boolean;
    }): Promise<{ order: { id: string; status: string } }> => {
      const response = await api.post(`/orders/${orderId}/payments/${paymentId}/refund`, body);
      return response.data;
    },
    onSuccess: () => {
      invalidateBills(queryClient);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer'] });
      toast.success(i18n.t('pos:refund.done'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:refund.failed')));
    },
  });
};

// ========================================
// PROGRESSIVE ("DUTCH-STYLE") PAYMENTS
// ========================================

export const usePayableItems = (orderId: string | null) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['payableItems', orderId, branchId],
    queryFn: async (): Promise<PayableItemsSummary> => {
      const response = await api.get(`/orders/${orderId}/payments/payable-items`);
      return response.data;
    },
    enabled: !!orderId,
    staleTime: 0,
    // Real-time invalidation comes from usePosSocket on order:updated.
  });
};

/** What is still owed on each of several bills (hesap bölme). */
export const usePayableBills = (orderIds: string[], enabled: boolean) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQueries({
    queries: orderIds.map((orderId) => ({
      queryKey: ['payableItems', orderId, branchId],
      queryFn: async (): Promise<PayableItemsSummary> => {
        const response = await api.get(`/orders/${orderId}/payments/payable-items`);
        return response.data;
      },
      enabled,
      staleTime: 0,
    })),
    combine: (results) => ({
      bills: results.map((q) => q.data).filter((d): d is PayableItemsSummary => !!d),
      isReady: results.every((q) => !!q.data),
      isFetching: results.some((q) => q.isFetching),
    }),
  });
};

export const usePayByItems = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      data: PayItemsDto & { orderId: string },
    ): Promise<PayItemsResponse> => {
      const { orderId, ...body } = data;
      // Client-side idempotency key so a network retry recovers the
      // same payment instead of double-charging. Mirrors useCreatePayment.
      const bodyWithKey = {
        ...body,
        idempotencyKey: body.idempotencyKey ?? crypto.randomUUID(),
      };
      const response = await api.post(
        `/orders/${orderId}/payments/items`,
        bodyWithKey,
      );
      return response.data;
    },
    onSuccess: () => {
      invalidateBills(queryClient);
      toast.success(i18n.t('pos:progressive.paymentRecorded'));
    },
    onError: (error: any) => {
      toast.error(
        getApiErrorMessage(error, i18n.t('pos:progressive.paymentFailed')),
      );
    },
  });
};

// ========================================
// CUSTOMER ORDERS - STAFF HOOKS
// ========================================

export const usePendingOrders = () => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['orders', 'pending', branchId],
    queryFn: async (): Promise<Order[]> => {
      const response = await api.get<Order[]>('/orders', {
        params: { status: 'PENDING_APPROVAL' },
      });
      return response.data;
    },
    // Real-time updates via Socket.IO - no polling needed
  });
};

export const useApproveOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (orderId: string): Promise<Order> => {
      const response = await api.post(`/orders/${orderId}/approve`);
      return response.data;
    },
    onSuccess: () => {
      // Invalidate all order queries (including filtered ones)
      queryClient.invalidateQueries({ 
        queryKey: ['orders'],
        refetchType: 'all' 
      });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('common:notifications.orderApprovedSuccessfully'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.orderApproveFailed')));
    },
  });
};

// ========================================
// WAITER REQUESTS - STAFF HOOKS
// ========================================

export const useWaiterRequests = () => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['waiterRequests', branchId],
    queryFn: async (): Promise<WaiterRequest[]> => {
      const response = await api.get<WaiterRequest[]>('/customer-orders/waiter-requests/tenant/active');
      return response.data;
    },
    // Real-time updates delivered via Socket.IO (see usePosSocket).
  });
};

export const useAcknowledgeWaiterRequest = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (requestId: string): Promise<WaiterRequest> => {
      const response = await api.patch(`/customer-orders/waiter-requests/${requestId}/acknowledge`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['waiterRequests'],
        refetchType: 'all'
      });
      toast.success(i18n.t('common:notifications.waiterRequestAcknowledged'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.requestAcknowledgeFailed')));
    },
  });
};

export const useCompleteWaiterRequest = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (requestId: string): Promise<WaiterRequest> => {
      const response = await api.patch(`/customer-orders/waiter-requests/${requestId}/complete`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['waiterRequests'],
        refetchType: 'all'
      });
      toast.success(i18n.t('common:notifications.waiterRequestCompleted'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.requestCompleteFailed')));
    },
  });
};

// ========================================
// BILL REQUESTS - STAFF HOOKS
// ========================================

export const useBillRequests = () => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['billRequests', branchId],
    queryFn: async (): Promise<BillRequest[]> => {
      const response = await api.get<BillRequest[]>('/customer-orders/bill-requests/tenant/active');
      return response.data;
    },
    // Real-time updates delivered via Socket.IO (see usePosSocket).
  });
};

export const useAcknowledgeBillRequest = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (requestId: string): Promise<BillRequest> => {
      const response = await api.patch(`/customer-orders/bill-requests/${requestId}/acknowledge`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['billRequests'],
        refetchType: 'all'
      });
      toast.success(i18n.t('common:notifications.billRequestAcknowledged'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.requestAcknowledgeFailed')));
    },
  });
};

export const useCompleteBillRequest = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (requestId: string): Promise<BillRequest> => {
      const response = await api.patch(`/customer-orders/bill-requests/${requestId}/complete`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['billRequests'],
        refetchType: 'all'
      });
      toast.success(i18n.t('common:notifications.billRequestCompleted'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.requestCompleteFailed')));
    },
  });
};

// ========================================
// TABLE TRANSFER - STAFF HOOKS
// ========================================

export interface TransferTableOrdersDto {
  sourceTableId: string;
  targetTableId: string;
  allowMerge?: boolean;
}

export interface TransferTableResponse {
  message: string;
  transferredOrders: Order[];
  sourceTable: { id: string; number: string; newStatus: string };
  targetTable: { id: string; number: string; newStatus: string };
}

export const useTransferTableOrders = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: TransferTableOrdersDto): Promise<TransferTableResponse> => {
      const response = await api.post('/orders/transfer-table', data);
      return response.data;
    },
    onSuccess: (data) => {
      // Invalidate orders and tables queries
      queryClient.invalidateQueries({
        queryKey: ['orders'],
        refetchType: 'all'
      });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      toast.success(i18n.t('pos:transfer.success', {
        sourceTable: data.sourceTable.number,
        targetTable: data.targetTable.number,
      }));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('pos:transfer.failed')));
    },
  });
};
