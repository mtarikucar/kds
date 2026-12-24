import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, X } from 'lucide-react';
import { toast } from 'sonner';
import OnTop from '../../components/ui/OnTop';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { lazyWithReload } from '../../utils/lazyWithReload';
import { canFly, takeEntry, useArrivalStore } from './arrivalStore';
import { useVenuePlaces } from './useVenuePlace';

const VenueLocationModal = lazyWithReload(() => import('./VenueLocationModal'));

/** The branch on show and its place on the map, once both are known, with the window that changes it. */
function useLocation() {
  const { t } = useTranslation(['floorPlan']);
  const branchId = useBranchScopeStore((s) => s.branchId);
  const { find, branches, ready } = useVenuePlaces();
  const start = useArrivalStore((s) => s.start);
  const [open, setOpen] = useState(false);
  const branch = ready ? branches?.find((b) => b.id === branchId) : undefined;
  if (!branch) return null;
  const place = find(branch.id);
  const editor = open && (
    <OnTop>
      <Suspense fallback={null}>
        <VenueLocationModal
          branch={branch}
          current={place}
          onClose={() => setOpen(false)}
          onSaved={(at) => {
            setOpen(false);
            const to = find(branch.id, at);
            if (!to || !canFly(true)) return toast.success(t('floorPlan:arrival.saved'));
            takeEntry();
            start({ from: null, to, fresh: true });
          }}
        />
      </Suspense>
    </OnTop>
  );
  return { branch, place, editor, edit: () => setOpen(true) };
}

/** Puts the branch on the map; saving it plays the landing right away. */
export function LocationButton() {
  const { t } = useTranslation(['floorPlan']);
  const here = useLocation();
  if (!here) return null;
  const { place, edit, editor } = here;
  return (
    <>
      <button
        type="button"
        title={t(place ? 'floorPlan:arrival.editLocation' : 'floorPlan:arrival.addHint')}
        aria-label={t(place ? 'floorPlan:arrival.editLocation' : 'floorPlan:arrival.addLocation')}
        onClick={edit}
        className={`h-11 min-w-11 px-3 text-sm font-semibold flex items-center justify-center gap-1.5 ${
          place ? 'text-[#2c1226]/75 hover:text-[#2c1226] hover:bg-[#2c1226]/[.06]' : 'bg-[#f2600c] text-white hover:bg-[#d9520a]'
        }`}
      >
        <MapPin className="w-5 h-5" /> {!place && <span className="hidden sm:inline">{t('floorPlan:arrival.addLocation')}</span>}
      </button>
      {editor}
    </>
  );
}

const laterKey = (branchId: string) => `arrival.later.${branchId}`;
const putOff = (branchId: string) => {
  try {
    return !!localStorage.getItem(laterKey(branchId));
  } catch {
    return false;
  }
};

/**
 * Nobody can land at a branch that is not on the map. This says so until it is
 * put there, or until somebody waves it off on this device; where there would
 * be no landing anyway it says nothing.
 */
export function LocationInvite({ className = '' }: { className?: string }) {
  const { t } = useTranslation(['floorPlan']);
  const here = useLocation();
  const [gone, setGone] = useState<string | null>(null);
  if (!here) return null;
  const { branch, place, edit, editor } = here;
  if (place || gone === branch.id || putOff(branch.id) || !canFly()) return editor || null;
  return (
    <div className={`flex w-fit max-w-full items-center rounded-3xl ${className}`}>
      <button type="button" onClick={edit} className="flex min-h-14 items-center gap-3 py-2 ps-2.5 text-start text-sm font-semibold leading-snug">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#f2600c] text-white">
          <MapPin className="h-5 w-5" />
        </span>
        {t('floorPlan:arrival.addHint')}
      </button>
      <button
        type="button"
        title={t('floorPlan:panel.later')}
        aria-label={t('floorPlan:panel.later')}
        onClick={() => {
          setGone(branch.id);
          try {
            localStorage.setItem(laterKey(branch.id), '1');
          } catch {
            /* private mode: it comes back next time */
          }
        }}
        className="grid h-11 w-11 shrink-0 place-items-center text-[#2c1226]/55 hover:text-[#2c1226]"
      >
        <X className="h-4 w-4" />
      </button>
      {editor}
    </div>
  );
}
