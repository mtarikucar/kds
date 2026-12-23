import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, TileLayer } from 'react-leaflet';
import type { Map as LeafletMap } from 'leaflet';
import { Loader2, LocateFixed, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import 'leaflet/dist/leaflet.css';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { useGeolocation } from '../../hooks/useGeolocation';
import { getApiErrorMessage } from '../../lib/api-error';
import { useUpdateBranch } from '../branches/branchesApi';
import type { Place } from './arrivalStore';

const TURKEY: [number, number] = [39, 35.2];

interface Props {
  branch: { id: string; name: string };
  current: Place | null;
  onClose: () => void;
  onSaved: (at: { lat: number; lng: number }) => void;
}

/** Puts a branch on the map: slide the map until the pin stands on the building. */
export default function VenueLocationModal({ branch, current, onClose, onSaved }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const map = useRef<LeafletMap>(null);
  const update = useUpdateBranch();
  const { getCurrentPosition, loading, error } = useGeolocation();
  const [tooFar, setTooFar] = useState(false);

  const locate = async () => {
    const here = await getCurrentPosition();
    if (here) map.current?.setView([here.latitude, here.longitude], 19);
  };

  const save = async () => {
    if (!map.current) return;
    // From far out the pin covers a whole district.
    if (map.current.getZoom() < 16) return setTooFar(true);
    const { lat, lng } = map.current.getCenter().wrap();
    try {
      await update.mutateAsync({ id: branch.id, input: { latitude: lat, longitude: lng } });
      onSaved({ lat, lng });
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('common:notifications.operationFailed')));
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('floorPlan:arrival.locationTitle')} size="lg">
      <p className="text-sm text-slate-600">{t('floorPlan:arrival.locationHint')}</p>
      <div className="relative isolate mt-3 h-[min(26rem,50dvh)] overflow-hidden rounded-xl border border-slate-200">
        <MapContainer
          ref={map}
          center={current ? [current.lat, current.lng] : TURKEY}
          zoom={current ? 18 : 6}
          maxZoom={19}
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
        </MapContainer>
        <MapPin
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 z-[1000] h-10 w-10 -translate-x-1/2 -translate-y-full fill-orange-500 stroke-white drop-shadow-lg"
        />
      </div>
      {(tooFar || error) && (
        <p role="alert" className="mt-2 text-sm text-amber-700">{tooFar ? t('floorPlan:arrival.zoomIn') : error}</p>
      )}
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <Button variant="outline" onClick={locate} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LocateFixed className="mr-2 h-4 w-4" />}
          {t('floorPlan:arrival.useMine')}
        </Button>
        <Button variant="primary" onClick={save} disabled={update.isPending}>{t('floorPlan:arrival.save')}</Button>
      </div>
    </Modal>
  );
}
