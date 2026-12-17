import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';

export interface HappyHour {
  id: string;
  name: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  discountPercent: number | string;
  categoryIds: string[];
  productIds: string[];
  branchId: string | null;
  isActive: boolean;
}

export type HappyHourInput = Omit<HappyHour, 'id' | 'discountPercent'> & {
  discountPercent: number;
};

const onError = (e: unknown) =>
  toast.error(getApiErrorMessage(e, i18n.t('menu:priceRules.saveFailed')));

/** Prices change on the POS and QR menu once rules change. */
const useInvalidatePrices = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['happy-hours'] });
    qc.invalidateQueries({ queryKey: ['branch-prices'] });
    qc.invalidateQueries({ queryKey: ['products'] });
  };
};

export const useBranchPrices = (productId?: string) =>
  useQuery({
    queryKey: ['branch-prices', productId],
    queryFn: async (): Promise<{ branchId: string; price: string | number }[]> =>
      (await api.get(`/price-rules/products/${productId}/branch-prices`)).data,
    enabled: !!productId,
  });

export const useSetBranchPrices = (productId?: string) => {
  const invalidate = useInvalidatePrices();
  return useMutation({
    mutationFn: async (prices: { branchId: string; price: number | null }[]) =>
      (await api.put(`/price-rules/products/${productId}/branch-prices`, { prices })).data,
    onSuccess: () => {
      invalidate();
      toast.success(i18n.t('menu:priceRules.saved'));
    },
    onError,
  });
};

export const useHappyHours = () =>
  useQuery({
    queryKey: ['happy-hours'],
    queryFn: async (): Promise<HappyHour[]> => (await api.get('/price-rules/happy-hours')).data,
  });

export const useSaveHappyHour = () => {
  const invalidate = useInvalidatePrices();
  return useMutation({
    mutationFn: async ({ id, ...v }: HappyHourInput & { id?: string }) =>
      id
        ? (await api.patch(`/price-rules/happy-hours/${id}`, v)).data
        : (await api.post('/price-rules/happy-hours', v)).data,
    onSuccess: () => {
      invalidate();
      toast.success(i18n.t('menu:priceRules.saved'));
    },
    onError,
  });
};

export const useDeleteHappyHour = () => {
  const invalidate = useInvalidatePrices();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/price-rules/happy-hours/${id}`)).data,
    onSuccess: invalidate,
    onError,
  });
};
