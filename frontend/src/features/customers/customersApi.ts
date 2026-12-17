import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { Customer, CustomerAccount, PaginatedResponse } from '../../types';

export const useCustomers = () => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['customers', branchId],
    queryFn: async (): Promise<PaginatedResponse<Customer>> => {
      const response = await api.get<PaginatedResponse<Customer>>('/customers');
      return response.data;
    },
  });
};

export const useCustomer = (id: string) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['customer', id, branchId],
    queryFn: async () => {
      const response = await api.get(`/customers/${id}`);
      return response.data;
    },
    enabled: !!id,
  });
};

export const useCreateCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: any) => {
      const response = await api.post('/customers', data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast.success(i18n.t('common:notifications.customerCreatedSuccessfully'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.operationFailed')));
    },
  });
};

export const useUpdateCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const response = await api.patch(`/customers/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast.success(i18n.t('common:notifications.customerUpdatedSuccessfully'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.operationFailed')));
    },
  });
};

export const useDeleteCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete(`/customers/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      toast.success(i18n.t('common:notifications.customerDeletedSuccessfully'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.operationFailed')));
    },
  });
};

/** Customer lookup for the POS account (veresiye) picker. */
export const useCustomerSearch = (search: string, enabled = true) => {
  const term = search.trim();
  return useQuery({
    queryKey: ['customers', 'search', term],
    queryFn: async (): Promise<PaginatedResponse<Customer>> => {
      const response = await api.get<PaginatedResponse<Customer>>('/customers', {
        params: { search: term || undefined, limit: 8 },
      });
      return response.data;
    },
    enabled,
    staleTime: 30_000,
  });
};

/** Balance, limit and statement of one customer's cari hesap. */
export const useCustomerAccount = (customerId: string | undefined) =>
  useQuery({
    queryKey: ['customer-account', customerId],
    queryFn: async (): Promise<CustomerAccount> => {
      const response = await api.get<CustomerAccount>(`/customer-accounts/${customerId}`);
      return response.data;
    },
    enabled: !!customerId,
  });

/** Customers with an open balance, largest debt first. */
export const useOpenCustomerAccounts = () =>
  useQuery({
    queryKey: ['customer-accounts'],
    queryFn: async (): Promise<CustomerAccount['customer'][]> => {
      const response = await api.get<CustomerAccount['customer'][]>('/customer-accounts');
      return response.data;
    },
  });

const invalidateAccount = (queryClient: ReturnType<typeof useQueryClient>, id: string) => {
  queryClient.invalidateQueries({ queryKey: ['customer-account', id] });
  queryClient.invalidateQueries({ queryKey: ['customer-accounts'] });
  queryClient.invalidateQueries({ queryKey: ['customers'] });
};

export const useCollectAccountPayment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      customerId,
      ...data
    }: {
      customerId: string;
      amount: number;
      method: 'CASH' | 'CARD' | 'DIGITAL';
      note?: string;
    }) => {
      const response = await api.post(`/customer-accounts/${customerId}/collections`, {
        ...data,
        idempotencyKey: crypto.randomUUID(),
      });
      return response.data;
    },
    onSuccess: (_d, vars) => {
      invalidateAccount(queryClient, vars.customerId);
      toast.success(i18n.t('customers:customers.account.collected'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.operationFailed')));
    },
  });
};

export const useSetCreditLimit = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ customerId, creditLimit }: { customerId: string; creditLimit: number | null }) => {
      const response = await api.patch(`/customer-accounts/${customerId}/credit-limit`, { creditLimit });
      return response.data;
    },
    onSuccess: (_d, vars) => {
      invalidateAccount(queryClient, vars.customerId);
      toast.success(i18n.t('customers:customers.account.limitSaved'));
    },
    onError: (error: any) => {
      toast.error(getApiErrorMessage(error, i18n.t('common:notifications.operationFailed')));
    },
  });
};

// ── Sadakat kuralları ─────────────────────────────────────────────
export type LoyaltyTierKey = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';
export interface LoyaltySettings {
  pointsPerCurrencyUnit: number;
  currencyPerPoint: number;
  minRedeemPoints: number;
  welcomeBonus: number;
  birthdayBonus: number;
  tiers: Record<LoyaltyTierKey, { threshold: number; multiplier: number; name: string }>;
}

export const useLoyaltySettings = (enabled = true) =>
  useQuery<LoyaltySettings>({
    queryKey: ['loyalty-settings'],
    queryFn: async () => (await api.get('/loyalty-settings')).data,
    enabled,
    staleTime: 5 * 60_000,
  });

export const useSaveLoyaltySettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: Partial<Omit<LoyaltySettings, 'tiers'>> & {
      tiers?: Partial<Record<LoyaltyTierKey, { threshold?: number; multiplier?: number }>>;
    }) => (await api.put('/loyalty-settings', v)).data as LoyaltySettings,
    onSuccess: (data) => qc.setQueryData(['loyalty-settings'], data),
  });
};
