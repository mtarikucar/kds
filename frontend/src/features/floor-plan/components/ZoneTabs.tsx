import { useTranslation } from 'react-i18next';
import { Plus, Settings2, Trees, Building2 } from 'lucide-react';
import { FloorZone, FloorZoneKind } from '../../../types';
import type { AlertKind } from '../venueAlerts';

interface Props {
  zones: FloorZone[];
  activeZoneId: string | null;
  /** Tables that are calling: their areas get a dot. */
  alerts?: ReadonlyMap<string, AlertKind>;
  editable: boolean;
  onSelect: (zoneId: string) => void;
  onAddZone: () => void;
  onOpenSettings: (zoneId: string) => void;
}

export default function ZoneTabs({ zones, activeZoneId, alerts, editable, onSelect, onAddZone, onOpenSettings }: Props) {
  const { t } = useTranslation(['floorPlan']);

  return (
    <div className="flex items-center gap-1 overflow-x-auto px-2 md:py-1">
      {zones.map((z) => {
        const active = z.id === activeZoneId;
        const Icon = z.kind === FloorZoneKind.OUTDOOR ? Trees : Building2;
        return (
          <button
            key={z.id}
            type="button"
            onClick={() => onSelect(z.id)}
            className={[
              'tab group',
              active ? 'tab-on' : 'hover:bg-slate-100',
            ].join(' ')}
          >
            <Icon className="w-3.5 h-3.5" />
            {z.name}
            {!editable && <span className="text-xs opacity-70">({z.tables.length})</span>}
            {alerts && z.tables.some((tb) => alerts.has(tb.id)) && <span className="h-2 w-2 shrink-0 rounded-full bg-[#c2185b]" aria-hidden />}
            {active && editable && (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => { e.stopPropagation(); onOpenSettings(z.id); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onOpenSettings(z.id); } }}
                className="ml-1 opacity-70 hover:opacity-100"
                aria-label={t('floorPlan:zoneSettings')}
              >
                <Settings2 className="w-3.5 h-3.5" />
              </span>
            )}
          </button>
        );
      })}
      {editable && (
        <button
          type="button"
          onClick={onAddZone}
          className="flex items-center gap-1 px-3 h-10 text-sm font-semibold text-slate-700 hover:text-slate-900"
        >
          <Plus className="w-4 h-4" />
          {t('floorPlan:addZone')}
        </button>
      )}
    </div>
  );
}
