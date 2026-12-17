import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { useCategories } from '../menu/menuApi';
import type { VirtualBrand } from '../../types';

export interface BrandSalesRow {
  brandId: string | null;
  name: string | null;
  color: string | null;
  revenue: number;
  quantity: number;
  orderCount: number;
}

export const useVirtualBrands = () => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['virtual-brands', branchId],
    queryFn: async (): Promise<VirtualBrand[]> => (await api.get('/virtual-brands')).data,
    staleTime: 5 * 60_000,
  });
};

const useInvalidate = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['virtual-brands'] });
    qc.invalidateQueries({ queryKey: ['categories'] });
  };
};

const onError = (e: unknown) =>
  toast.error(getApiErrorMessage(e, i18n.t('menu:brands.saveFailed')));

export const useCreateVirtualBrand = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (v: { name: string; color?: string }) =>
      (await api.post('/virtual-brands', v)).data as VirtualBrand,
    onSuccess: invalidate,
    onError,
  });
};

export const useUpdateVirtualBrand = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, ...v }: { id: string; name?: string; color?: string; isActive?: boolean }) =>
      (await api.patch(`/virtual-brands/${id}`, v)).data as VirtualBrand,
    onSuccess: invalidate,
    onError,
  });
};

export const useDeleteVirtualBrand = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/virtual-brands/${id}`)).data,
    onSuccess: invalidate,
    onError,
  });
};

export const useBrandSales = (
  range: { startDate?: string; endDate?: string },
  enabled = true,
) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: ['virtual-brands', 'sales', range, branchId],
    queryFn: async (): Promise<BrandSalesRow[]> =>
      (await api.get('/virtual-brands/sales', { params: range })).data,
    enabled,
  });
};

type BrandRef = Pick<VirtualBrand, 'id' | 'name' | 'color'>;
export { brandsOfItems } from '../../components/virtualBrands/brandMapContext';

/** categoryId -> brand, built from the menu's categories. */
export const useCategoryBrandMap = () => {
  const { data: categories } = useCategories();
  return useMemo(() => {
    const m = new Map<string, BrandRef>();
    for (const c of categories ?? []) {
      if (c.virtualBrand) m.set(c.id, c.virtualBrand);
    }
    return m;
  }, [categories]);
};
