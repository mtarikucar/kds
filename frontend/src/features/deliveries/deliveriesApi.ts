import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import i18n from '../../i18n/config';
import { useBranchScopeStore } from '../../store/branchScopeStore';

export type DeliveryStatus = 'ASSIGNED' | 'ON_THE_WAY' | 'DELIVERED';

export interface DeliveryOrder {
  id: string;
  orderNumber: string;
  status: string;
  source: string | null;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  deliveryStatus: DeliveryStatus | null;
  courierId: string | null;
  courier: { id: string; firstName: string | null; lastName: string | null } | null;
  courierAssignedAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  finalAmount: number;
  paidAmount: number;
  remainingDue: number;
  notes: string | null;
  createdAt: string;
  orderItems?: { product: { categoryId: string | null } | null }[];
}

export interface Courier {
  id: string;
  firstName: string | null;
  lastName: string | null;
  openRuns: number;
}

export interface CourierReportLine {
  courierId: string | null;
  courierName: string;
  runs: number;
  delivered: number;
  totalAmount: number;
  unpaidAmount: number;
  averageMinutes: number | null;
}

export interface DeliveryCustomer {
  id: string;
  name: string;
  phone: string;
  address: string | null;
  totalOrders: number;
  lastOrderAt: string | null;
}

const useBranchId = () => useBranchScopeStore((s) => s.branchId);

export const useDeliveryBoard = () => {
  const branchId = useBranchId();
  return useQuery({
    queryKey: ['deliveries', 'board', branchId],
    queryFn: async () => (await api.get<DeliveryOrder[]>('/deliveries')).data,
    refetchInterval: 15_000,
  });
};

export const useMyDeliveries = () => {
  const branchId = useBranchId();
  return useQuery({
    queryKey: ['deliveries', 'mine', branchId],
    queryFn: async () => (await api.get<DeliveryOrder[]>('/deliveries/mine')).data,
    refetchInterval: 15_000,
  });
};

export const useCouriers = () => {
  const branchId = useBranchId();
  return useQuery({
    queryKey: ['deliveries', 'couriers', branchId],
    queryFn: async () => (await api.get<Courier[]>('/deliveries/couriers')).data,
  });
};

export const useCourierReport = (enabled: boolean) => {
  const branchId = useBranchId();
  return useQuery({
    queryKey: ['deliveries', 'report', branchId],
    queryFn: async () =>
      (await api.get<{ from: string; to: string; couriers: CourierReportLine[] }>(
        '/deliveries/courier-report',
      )).data,
    enabled,
    refetchInterval: 60_000,
  });
};

/** Known customer by phone, for phone-order prefill. Null when unknown. */
export const lookupDeliveryCustomer = async (phone: string) =>
  (await api.get<DeliveryCustomer | null>('/deliveries/customer-lookup', { params: { phone } }))
    .data || null;

type Action =
  | { kind: 'assign'; orderId: string; courierId: string }
  | { kind: 'unassign'; orderId: string }
  | { kind: 'dispatch'; orderId: string }
  | { kind: 'delivered'; orderId: string };

export const useDeliveryAction = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (a: Action) => {
      switch (a.kind) {
        case 'assign':
          return (await api.post(`/deliveries/${a.orderId}/assign`, { courierId: a.courierId })).data;
        case 'unassign':
          return (await api.delete(`/deliveries/${a.orderId}/assign`)).data;
        case 'dispatch':
          return (await api.post(`/deliveries/${a.orderId}/dispatch`)).data;
        case 'delivered':
          return (await api.post(`/deliveries/${a.orderId}/delivered`)).data;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deliveries'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('deliveryOrders:courier.actionFailed')));
    },
  });
};
