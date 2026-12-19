import { MapContainer, TileLayer, Marker, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useEffect } from 'react';
import 'leaflet/dist/leaflet.css';

const LEAFLET_ASSET_BASE = `${import.meta.env.BASE_URL || '/'}leaflet`;
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: `${LEAFLET_ASSET_BASE}/marker-icon-2x.png`,
  iconUrl: `${LEAFLET_ASSET_BASE}/marker-icon.png`,
  shadowUrl: `${LEAFLET_ASSET_BASE}/marker-shadow.png`,
});

/** Zoom the map so the whole delivery circle stays in view. */
function FitCircle({ lat, lng, radiusKm }: { lat: number; lng: number; radiusKm: number }) {
  const map = useMap();
  useEffect(() => {
    if (radiusKm > 0) {
      map.fitBounds(L.latLng(lat, lng).toBounds(radiusKm * 2000), { padding: [12, 12] });
    } else {
      map.setView([lat, lng], 13);
    }
  }, [lat, lng, radiusKm, map]);
  return null;
}

/** Read-only preview of the teslimat alanı around the restaurant. */
const DeliveryZoneMap = ({
  latitude,
  longitude,
  radiusKm,
}: {
  latitude: number;
  longitude: number;
  radiusKm: number;
}) => (
  <div className="h-56 overflow-hidden rounded-lg border border-slate-200">
    <MapContainer
      center={[latitude, longitude]}
      zoom={13}
      style={{ height: '100%', width: '100%' }}
      scrollWheelZoom={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitCircle lat={latitude} lng={longitude} radiusKm={radiusKm} />
      <Marker position={[latitude, longitude]} />
      {radiusKm > 0 && (
        <Circle
          center={[latitude, longitude]}
          radius={radiusKm * 1000}
          pathOptions={{ color: '#4F46E5', fillColor: '#4F46E5', fillOpacity: 0.15 }}
        />
      )}
    </MapContainer>
  </div>
);

export default DeliveryZoneMap;
