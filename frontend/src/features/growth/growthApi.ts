import { useQuery } from '@tanstack/react-query';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';

/** How the restaurant does and which selling tools it uses (GET /onboarding/growth). */
export interface GrowthSignals {
  days: number;
  sales: { total: number; orders: number; averageOrder: number };
  /** 0 = Sunday … 6 = Saturday. */
  quietDay: { dow: number; belowPercent: number } | null;
  menu: { products: number; withPhoto: number; combos: number; extras: number };
  happyHours: number;
  tableOrdering: { enabled: boolean; orders: number };
  online: { delivery: boolean; pickup: boolean; orders: number };
  customers: { total: number; returning: number; away: number; pushReach: number };
  stampCard: boolean;
  wheel: boolean;
  pushSent: number;
  customerApp: boolean;
  googleReviews: boolean;
  reservations: number;
  platforms: number;
  branches: number;
}

export const useGrowthSignals = () => {
  const role = useAuthStore((s) => s.user?.role);
  return useQuery({
    queryKey: ['onboarding', 'growth'],
    queryFn: async (): Promise<GrowthSignals> => (await api.get('/onboarding/growth')).data,
    enabled: role === 'ADMIN' || role === 'MANAGER',
    staleTime: 60_000,
  });
};
