import { useCallback, useEffect, useState } from 'react';
import { useGetTenantSettings } from '../../hooks/useCurrency';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { useListBranches, type Branch } from '../branches/branchesApi';
import { canFly, entryLeft, takeEntry, useArrivalStore, type Place } from './arrivalStore';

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
  const at = { lat: spot.latitude, lng: spot.longitude };
  // A lone branch is usually still called "Main"; the restaurant's name says more.
  if (branches.length === 1) return { name: restaurant?.name || branch.name, ...at };
  return { name: branch.name, of: restaurant?.name || undefined, ...at };
}

/** Finds the place of any branch (`at`: it stands there now); `ready` once both sources have answered. */
export function useVenuePlaces() {
  const { data: branches } = useListBranches();
  const { data: settings, isError } = useGetTenantSettings();
  const find = useCallback(
    (id: string | null, at?: { lat: number; lng: number }) => {
      const branch = branches?.find((b) => b.id === id);
      return placeOf(branch && at ? { ...branch, latitude: at.lat, longitude: at.lng } : branch, branches ?? [], settings);
    },
    [branches, settings],
  );
  return { find, branches, ready: !!branches && (!!settings || isError) };
}

/** Who does not know by then where the venue is stays on the ground. */
const DECIDES_MS = 1500;

/** Signing in opens the dashboard from the sky, once per session. True as long as it may still turn out that way. */
export function useLandOnEntry(): boolean {
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { find, ready } = useVenuePlaces();
  const start = useArrivalStore((s) => s.start);
  const [open, setOpen] = useState(() => entryLeft() && canFly());
  const known = ready && !!branchId;
  useEffect(() => {
    if (!open) return;
    const decide = () => {
      setOpen(false);
      const to = known ? find(branchId) : null;
      if (takeEntry() && to) start({ from: null, to });
    };
    if (known) return decide();
    const timer = setTimeout(decide, DECIDES_MS);
    return () => clearTimeout(timer);
  }, [open, known, branchId, find, start]);
  return open && !known;
}
