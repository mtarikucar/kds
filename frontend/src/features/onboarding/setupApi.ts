import { useQuery } from '@tanstack/react-query';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';

/**
 * What a new restaurant has done so far on the way to its first order.
 * Backend: GET /onboarding/progress (tenant-wide, ADMIN/MANAGER).
 */
export interface SetupProgress {
  products: number;
  tables: number;
  orders: number;
  paidOrders: number;
  staff: number;
  /** ≥ 3 products and at least one order — the "activated" definition. */
  ready: boolean;
}

export const setupProgressKey = ['onboarding', 'progress'] as const;

export const useSetupProgress = (opts: { enabled?: boolean; poll?: boolean } = {}) => {
  const role = useAuthStore((s) => s.user?.role);
  // demoMode, not user.isDemo: a profile refetch can drop the flag.
  const isDemo = useAuthStore((s) => s.demoMode || !!s.user?.isDemo);
  const allowed = (role === 'ADMIN' || role === 'MANAGER') && !isDemo;
  return useQuery({
    queryKey: setupProgressKey,
    queryFn: async (): Promise<SetupProgress> => {
      const r = await api.get<SetupProgress>('/onboarding/progress');
      return r.data;
    },
    enabled: allowed && opts.enabled !== false,
    staleTime: 15_000,
    refetchInterval: opts.poll ? 5_000 : false,
  });
};
