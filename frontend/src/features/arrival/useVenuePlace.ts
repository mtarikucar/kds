import { useCallback, useEffect } from 'react';
import { useGetTenantSettings } from '../../hooks/useCurrency';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { useListBranches, type Branch } from '../branches/branchesApi';
import { canFly, takeEntry, useArrivalStore, type Place } from './arrivalStore';

type Spot = { name?: string; latitude?: number | null; longitude?: number | null } | undefined;

/**
 * Where a branch stands. The main branch (or the only one) falls back to the
 * restaurant's location from the QR menu settings.
 */
export function placeOf(branch: Branch | undefined, branches: Branch[], restaurant: Spot): Place | null {
  if (!branch) return null;
  const own = branch.latitude != null && branch.longitude != null;
  const spot: Spot = own ? branch : branch.isHeadquarters || branches.length === 1 ? restaurant : undefined;
  if (spot?.latitude == null || spot.longitude == null) return null;
  // A lone branch is usually still called "Main"; the restaurant's name says more.
  const name = branches.length === 1 && restaurant?.name ? restaurant.name : branch.name;
  return { name, lat: spot.latitude, lng: spot.longitude };
}

/** Finds the place of any branch; `ready` once both sources have answered. */
export function useVenuePlaces() {
  const { data: branches } = useListBranches();
  const { data: settings, isError } = useGetTenantSettings();
  const find = useCallback(
    (id: string | null) => placeOf(branches?.find((b) => b.id === id), branches ?? [], settings),
    [branches, settings],
  );
  return { find, branches, ready: !!branches && (!!settings || isError) };
}

/** Signing in opens the dashboard from the sky, once per session. */
export function useLandOnEntry() {
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { find, ready } = useVenuePlaces();
  const start = useArrivalStore((s) => s.start);
  useEffect(() => {
    if (!ready || !branchId) return;
    const to = find(branchId);
    if (to && canFly() && takeEntry()) start({ from: null, to });
  }, [ready, branchId, find, start]);
}
