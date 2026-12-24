import { useSubscription } from '../../contexts/SubscriptionContext';
import { useAuthStore } from '../../store/authStore';
import { useGrowthSignals } from './growthApi';
import { growthItems, nextMoves } from './growthItems';

/** The growth list of this restaurant, ready to show. */
export function useGrowth() {
  const query = useGrowthSignals();
  const { hasFeature, hasIntegration, checkLimit } = useSubscription();
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const signals = query.data;
  const items = signals
    ? growthItems(signals, {
        hasFeature,
        hasIntegration,
        isAdmin,
        canOpenBranch: checkLimit('maxBranches', signals.branches).allowed,
      })
    : [];
  return { signals, items, next: nextMoves(items), isError: query.isError, refetch: query.refetch };
}
