import { useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Beer, Coffee, Pizza, Plus, Square, Trash2, UtensilsCrossed } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import {
  FloorZoneKind,
  TableStatus,
  type FloorPlan,
  type FloorTheme,
  type FloorZone,
  type VenueFloorDto,
} from '../../../types';
import { useCreateVenue } from '../floorPlanApi';
import { NumberField, ThemePicker } from './VenueFields';
import Venue3D from '../venue3d/Venue3D';
import {
  SIDE_MAX,
  SIDE_MIN,
  TABLES_MAX,
  TEMPLATES,
  generateVenue,
  type ExistingTable,
  type FloorSpec,
  type VenueTemplate,
} from '../venue3d/venueGenerator';

const TEMPLATE_ICON: Record<VenueTemplate, typeof Coffee> = {
  CAFE: Coffee,
  RESTAURANT: UtensilsCrossed,
  FASTFOOD: Pizza,
  BAR: Beer,
  EMPTY: Square,
};

type FloorDraft = FloorSpec & { key: number };

/** The generated plan as zones, so the live preview is the real renderer. */
function toZones(floors: VenueFloorDto[], adopted: Record<string, ExistingTable>): FloorZone[] {
  return floors.map((f, i) => {
    const id = `preview-${i}`;
    return {
      id,
      name: f.name,
      sortOrder: i,
      kind: f.kind ?? FloorZoneKind.INDOOR,
      canvasWidth: f.canvasWidth!,
      canvasHeight: f.canvasHeight!,
      gridSize: 20,
      backgroundOpacity: 1,
      unitsPerMeter: f.unitsPerMeter!,
      level: f.level ?? 0,
      wallHeight: f.wallHeight ?? 3,
      theme: f.theme,
      elements: f.elements.map((e, k) => ({
        id: `${id}-e${k}`, zoneId: id, type: e.type, x: e.x!, y: e.y!, width: e.width!, height: e.height!,
        rotation: e.rotation ?? 0, style: e.style, zIndex: e.zIndex ?? 0,
      })),
      tables: f.tables.map((tb, k) => {
        const known = 'id' in tb ? adopted[tb.id] : tb;
        return {
          id: `${id}-t${k}`, number: known.number, capacity: known.capacity, status: TableStatus.AVAILABLE, zoneId: id,
          posX: tb.posX, posY: tb.posY, width: tb.width, height: tb.height, rotation: tb.rotation,
          tableShape: tb.shape, activeOrderCount: 0,
        };
      }),
    };
  });
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  plan: FloorPlan;
  onCreated: (firstZoneId: string) => void;
}

/**
 * Quick setup: pick a kind of place, type the size and the number of tables,
 * and the whole venue — storeys, walls, counter, stairs, tables — is drawn in
 * 3D as you type. Existing areas are never touched; new ones are added.
 */
export default function QuickSetup({ isOpen, onClose, plan, onCreated }: Props) {
  if (!isOpen) return null;
  return <QuickSetupForm onClose={onClose} plan={plan} onCreated={onCreated} />;
}

function QuickSetupForm({ onClose, plan, onCreated }: Omit<Props, 'isOpen'>) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const createVenue = useCreateVenue();
  const usedNames = plan.zones.map((z) => z.name);

  const nameFor = (kind: FloorZoneKind, level: number, taken: string[]) => {
    const base =
      kind === FloorZoneKind.OUTDOOR
        ? t(level > 0 ? 'floorPlan:venue.names.terrace' : 'floorPlan:venue.names.garden')
        : level === 0
          ? t('floorPlan:venue.names.ground')
          : level < 0
            ? t('floorPlan:venue.names.basement')
            : t('floorPlan:venue.names.upper', { level });
    let name = base;
    for (let i = 2; taken.includes(name); i++) name = `${base} ${i}`;
    return name;
  };

  const [template, setTemplate] = useState<VenueTemplate>('CAFE');
  const [theme, setTheme] = useState<FloorTheme>({});
  const [floors, setFloors] = useState<FloorDraft[]>(() => {
    // With floors already on the plan this adds the next storey on top.
    const level = plan.zones.length ? Math.max(...plan.zones.map((z) => z.level)) + 1 : 0;
    return [
      {
        key: 0,
        name: nameFor(FloorZoneKind.INDOOR, level, usedNames),
        kind: FloorZoneKind.INDOOR,
        level,
        width: 10,
        depth: 8,
        tableCount: plan.unplacedTables.length ? Math.min(TABLES_MAX, plan.unplacedTables.length) : 10,
      },
    ];
  });
  const [focus, setFocus] = useState<number | null>(null);

  const patchFloor = (key: number, patch: Partial<FloorSpec>) =>
    setFloors((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  const addFloor = (kind: FloorZoneKind, where: 'up' | 'down' | 'ground') =>
    setFloors((list) => {
      const levels = [...list, ...plan.zones].map((f) => f.level);
      const level = where === 'ground' ? 0 : where === 'down' ? Math.min(...levels, 0) - 1 : Math.max(...levels, -1) + 1;
      const last = list[list.length - 1];
      return [
        ...list,
        {
          key: Math.max(...list.map((f) => f.key)) + 1,
          name: nameFor(kind, level, [...usedNames, ...list.map((f) => f.name)]),
          kind,
          level,
          width: last.width,
          depth: last.depth,
          tableCount: 8,
        },
      ];
    });

  // Typing stays fluid: the 3D preview may lag a frame behind the form.
  const deferred = useDeferredValue(useMemo(() => ({ template, theme, floors }), [template, theme, floors]));
  const generate = (spec: typeof deferred) =>
    generateVenue({
      ...spec,
      unplaced: plan.unplacedTables,
      existing: plan.zones,
      takenNumbers: [...plan.unplacedTables, ...plan.zones.flatMap((z) => z.tables)].map((tb) => tb.number),
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const preview = useMemo(() => generate(deferred), [deferred, plan]);
  const zones = useMemo(() => toZones(preview.floors, preview.adopted), [preview]);

  const names = floors.map((f) => f.name.trim());
  const badName = (i: number) =>
    names[i] === '' || names.indexOf(names[i]) !== i || usedNames.includes(names[i]);
  const invalid = names.some((_, i) => badName(i));
  const seats = zones.reduce((s, z) => s + z.tables.reduce((n, tb) => n + tb.capacity, 0), 0);
  const tableTotal = zones.reduce((s, z) => s + z.tables.length, 0);
  const focusIndex = focus === null ? -1 : floors.findIndex((f) => f.key === focus);

  const submit = async () => {
    try {
      const { zoneIds } = await createVenue.mutateAsync({ floors: generate({ template, theme, floors }).floors });
      onCreated(zoneIds[0]);
    } catch {
      /* the mutation shows the reason; the form stays open */
    }
  };

  const inputCls = 'w-full h-9 px-2.5 rounded-lg border text-sm focus:border-primary-400 focus:outline-none';

  return (
    <Modal isOpen onClose={onClose} title={t('floorPlan:venue.setupTitle')} size="full">
      <div className="flex flex-col lg:flex-row gap-5">
        <div className="lg:w-[22rem] shrink-0 space-y-5 order-2 lg:order-1">
          <section>
            <h3 className="text-sm font-semibold text-slate-800 mb-2">{t('floorPlan:venue.template')}</h3>
            <div className="grid grid-cols-5 gap-1.5">
              {(Object.keys(TEMPLATES) as VenueTemplate[]).map((id) => {
                const Icon = TEMPLATE_ICON[id];
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={template === id}
                    onClick={() => {
                      setTemplate(id);
                      setTheme({}); // each kind of place brings its own look
                    }}
                    className={[
                      'min-w-0 rounded-xl border px-1 py-2.5 flex flex-col items-center gap-1 text-[11px] leading-tight text-center',
                      template === id ? 'bg-primary-50 border-primary-300 text-primary-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
                    ].join(' ')}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="break-words w-full">{t(`floorPlan:venue.templates.${id}`)}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">{t('floorPlan:venue.floors')}</h3>
            {floors.map((f, i) => (
              <div key={f.key} className="rounded-xl border border-slate-200 p-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    value={f.name}
                    onChange={(e) => patchFloor(f.key, { name: e.target.value })}
                    maxLength={60}
                    aria-label={t('floorPlan:zone.name')}
                    aria-invalid={badName(i)}
                    className={`${inputCls} font-medium ${badName(i) ? 'border-red-300' : 'border-slate-200'}`}
                  />
                  {floors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setFloors((list) => list.filter((x) => x.key !== f.key))}
                      aria-label={t('floorPlan:venue.removeFloor', { name: f.name })}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {badName(i) && <p className="text-xs text-red-600">{t('floorPlan:venue.nameTaken')}</p>}
                <div className="grid grid-cols-3 gap-2">
                  <NumberField label={t('floorPlan:venue.widthM')} value={f.width} min={SIDE_MIN} max={SIDE_MAX} step={0.5} onChange={(width) => patchFloor(f.key, { width })} />
                  <NumberField label={t('floorPlan:venue.depthM')} value={f.depth} min={SIDE_MIN} max={SIDE_MAX} step={0.5} onChange={(depth) => patchFloor(f.key, { depth })} />
                  <NumberField label={t('floorPlan:venue.tableCount')} value={f.tableCount} min={0} max={TABLES_MAX} step={1} integer onChange={(tableCount) => patchFloor(f.key, { tableCount })} />
                </div>
                {preview.dropped[i] > 0 && (
                  <p className="flex gap-1.5 text-xs text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    {t('floorPlan:venue.dropped', { fit: zones[i]?.tables.length ?? 0, count: preview.dropped[i] })}
                  </p>
                )}
              </div>
            ))}
            {floors.length < 8 && (
              <div className="flex flex-wrap gap-2">
                {([
                  ['floorPlan:venue.addUpper', () => addFloor(FloorZoneKind.INDOOR, 'up')],
                  ['floorPlan:venue.addBasement', () => addFloor(FloorZoneKind.INDOOR, 'down')],
                  ['floorPlan:venue.addGarden', () => addFloor(FloorZoneKind.OUTDOOR, 'ground')],
                  ['floorPlan:venue.addTerrace', () => addFloor(FloorZoneKind.OUTDOOR, 'up')],
                ] as const).map(([key, run]) => (
                  <button key={key} type="button" onClick={run} className="h-8 px-2.5 rounded-lg border border-dashed border-slate-300 text-xs text-slate-600 flex items-center gap-1 hover:border-primary-400 hover:text-primary-700">
                    <Plus className="w-3.5 h-3.5" /> {t(key)}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <h3 className="text-sm font-semibold text-slate-800 mb-2">{t('floorPlan:venue.look')}</h3>
            <ThemePicker theme={{ ...TEMPLATES[template].theme, ...theme }} onChange={(p) => setTheme((cur) => ({ ...cur, ...p }))} />
          </section>
        </div>

        <div className="flex-1 min-w-0 order-1 lg:order-2 lg:sticky lg:top-0 self-start w-full">
          <div className="relative h-[38dvh] lg:h-[62dvh] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
            <Venue3D
              zones={zones}
              focusZoneId={focusIndex >= 0 ? (zones[focusIndex]?.id ?? null) : null}
              fallback={<div className="h-full flex items-center justify-center text-center px-6 text-sm text-slate-500">{t('floorPlan:venue.no3d')}</div>}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {floors.length > 1 && (
              <>
                <FocusChip active={focusIndex < 0} onClick={() => setFocus(null)}>{t('floorPlan:venue.wholeBuilding')}</FocusChip>
                {floors.map((f) => (
                  <FocusChip key={f.key} active={focus === f.key} onClick={() => setFocus(f.key)}>{f.name || '—'}</FocusChip>
                ))}
              </>
            )}
            <span className="text-xs text-slate-500 ml-auto">{t('floorPlan:venue.summary', { tables: tableTotal, seats })}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 mt-5 pt-4 border-t border-slate-100">
        <p className="text-xs text-slate-500 mr-auto max-w-md">
          {plan.unplacedTables.length > 0
            ? t('floorPlan:venue.usesExisting', { count: plan.unplacedTables.length })
            : t('floorPlan:venue.editableLater')}
        </p>
        <Button variant="outline" onClick={onClose}>{t('common:app.cancel')}</Button>
        <Button variant="primary" onClick={submit} isLoading={createVenue.isPending} disabled={invalid}>
          {t('floorPlan:venue.create')}
        </Button>
      </div>
    </Modal>
  );
}

function FocusChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={[
        'h-8 px-3 rounded-full border text-xs',
        active ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
      ].join(' ')}
    >
      {children}
    </button>
  );
}
