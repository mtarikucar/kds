import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { useBranchScopeStore } from '../../store/branchScopeStore';

export const ORDER_PERMISSIONS = [
  'ORDER_DISCOUNT',
  'ORDER_CANCEL',
  'ITEM_VOID',
  'ITEM_COMP',
] as const;
export type OrderPermission = (typeof ORDER_PERMISSIONS)[number];

export const ORDER_AUDIT_TYPES = [
  'DISCOUNT',
  'CANCEL',
  'ITEM_VOID',
  'COMP',
  'ORDER_DELETE',
  'REFUND',
] as const;

export interface MyOrderControls {
  role: string;
  permissions: string[];
  maxDiscountPercent: number | null;
  hasApprovalPin: boolean;
  canSetApprovalPin: boolean;
}

export interface StaffPermissions {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
  permissions: string[];
  maxDiscountPercent: number | null;
}

export interface OrderAuditEvent {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  type: string;
  amount: string | number;
  reason: string | null;
  actorName: string;
  actorRole: string | null;
  approvedByName: string | null;
  createdAt: string;
}

export interface OrderAuditReport {
  events: OrderAuditEvent[];
  summary: { type: string; count: number; amount: number }[];
  byUser: { actorName: string; type: string; count: number; amount: number }[];
}

export const useMyOrderControls = () =>
  useQuery<MyOrderControls>({
    queryKey: ['order-controls', 'me'],
    queryFn: async () => (await api.get('/order-controls/me')).data,
  });

export const useStaffPermissions = (enabled: boolean) =>
  useQuery<StaffPermissions[]>({
    queryKey: ['order-controls', 'users'],
    queryFn: async () => (await api.get('/order-controls/users')).data,
    enabled,
  });

export const useSetStaffPermissions = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      id: string;
      permissions: string[];
      maxDiscountPercent: number | null;
    }) =>
      (
        await api.patch(`/order-controls/users/${v.id}/permissions`, {
          permissions: v.permissions,
          maxDiscountPercent: v.maxDiscountPercent,
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['order-controls', 'users'] }),
  });
};

export const useSetApprovalPin = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pin: string | null) =>
      (await api.put('/order-controls/approval-pin', { pin })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['order-controls', 'me'] }),
  });
};

export const useOrderAuditEvents = (
  params: { startDate: string; endDate: string; type?: string },
  enabled: boolean,
) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<OrderAuditReport>({
    queryKey: ['order-controls', 'events', branchId, params],
    queryFn: async () =>
      (
        await api.get('/order-controls/events', {
          params: {
            startDate: params.startDate,
            endDate: params.endDate,
            ...(params.type ? { type: params.type } : {}),
            ...(branchId ? { branchId } : {}),
          },
        })
      ).data,
    enabled,
  });
};
