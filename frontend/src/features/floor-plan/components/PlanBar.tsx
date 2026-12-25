import { useTranslation } from 'react-i18next';
import {
  AppWindow, ArrowUpDown, ArrowUpNarrowWide, Circle, Columns2, CookingPot, DoorOpen, Grid3x3, List, Minus,
  MoreHorizontal, Plus, RectangleHorizontal, RectangleVertical, Redo2, Save, Shapes, Sprout, Square, Type,
  Undo2, Wand2, Wine, type LucideIcon,
} from 'lucide-react';
import { FloorElementType, TableShape, type FloorZone } from '../../../types';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu';
import { ELEMENT_PALETTE, TABLE_SHAPES } from '../constants';
import type { LiveView } from '../useLiveView';
import type { AlertKind } from '../venueAlerts';
import ZoneTabs from './ZoneTabs';

const ELEMENT_ICON: Record<string, LucideIcon> = {
  Minus, DoorOpen, Wine, CookingPot, Sprout, Shapes, Type, Square,
  AppWindow, ArrowUpNarrowWide, ArrowUpDown, RectangleVertical,
};
const SHAPE_ICON: Record<TableShape, LucideIcon> = {
  [TableShape.ROUND]: Circle,
  [TableShape.SQUARE]: Square,
  [TableShape.RECT]: RectangleHorizontal,
};

/** What the next tap on the plan puts there. */
export type Armed = { kind: 'element'; type: FloorElementType } | { kind: 'table'; shape: TableShape };

interface Props {
  /** Left out on a phone, where it stands in the header. */
  title?: string;
  zones: FloorZone[];
  /** The area shown; null while the whole building is. */
  activeZoneId: string | null;
  alerts?: ReadonlyMap<string, AlertKind>;
  onSelectZone: (zoneId: string) => void;
  onAddZone: () => void;
  onOpenSettings: (zoneId: string) => void;

  listOpen: boolean;
  onToggleList: () => void;
  canAddTable: boolean;
  onAddTable: () => void;
  armed: Armed | null;
  onArm: (what: Armed) => void;

  view: LiveView;
  onChangeView: (view: LiveView) => void;
  /** Undefined where there is no room for both. */
  split?: boolean;
  onToggleSplit: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  onQuickSetup: () => void;

  dirty: boolean;
  saving: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
}

const TOOL = 'grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-30';
const ON = 'bg-primary-50 !text-primary-800';

/** The one bar of the tables page: areas on the left, everything that changes the plan on the right. */
export default function PlanBar({
  title, zones, activeZoneId, alerts, onSelectZone, onAddZone, onOpenSettings,
  listOpen, onToggleList, canAddTable, onAddTable, armed, onArm,
  view, onChangeView, split, onToggleSplit, showGrid, onToggleGrid, onQuickSetup,
  dirty, saving, canUndo, canRedo, onUndo, onRedo, onSave,
}: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const drawn = zones.length > 0;
  const more = [
    { icon: Wand2, label: t('floorPlan:venue.quickSetup'), onSelect: onQuickSetup, on: false, disabled: dirty, hint: dirty ? t('floorPlan:venue.saveFirst') : undefined },
    { icon: Grid3x3, label: t('floorPlan:toggleGrid'), onSelect: onToggleGrid, on: showGrid },
    ...(split === undefined ? [] : [{ icon: Columns2, label: t('floorPlan:venue.sideBySide'), onSelect: onToggleSplit, on: split }]),
  ];

  return (
    <div className="relative z-20 flex shrink-0 flex-wrap items-center border-b border-slate-200 bg-white lg:flex-nowrap lg:pe-3">
      {title && <h1 className="ps-6 pe-3 text-lg font-semibold text-slate-900 max-xl:sr-only">{title}</h1>}
      {drawn && (
        <div className="min-w-0 max-lg:w-full max-lg:border-b max-lg:border-slate-100 lg:flex-1">
          <ZoneTabs
            zones={zones}
            activeZoneId={activeZoneId}
            alerts={alerts}
            editable
            onSelect={onSelectZone}
            onAddZone={onAddZone}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}

      <div className="flex min-w-0 items-center gap-0.5 px-1.5 py-1 max-lg:w-full lg:ms-auto lg:gap-1">
        <button type="button" onClick={onToggleList} aria-pressed={listOpen} aria-label={t('floorPlan:list')} title={t('floorPlan:list')} className={`${TOOL} ${listOpen ? ON : ''}`}>
          <List className="h-5 w-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={onAddTable}
          disabled={!canAddTable}
          aria-label={t('common:admin.addTable')}
          className="flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-40"
        >
          <Plus className="h-5 w-5" aria-hidden />
          <span className="sm:hidden">{t('floorPlan:addTable')}</span>
          <span className="max-sm:hidden">{t('common:admin.addTable')}</span>
        </button>
        {drawn && (
          <DropdownMenu className="max-sm:static">
            <DropdownMenuTrigger aria-label={t('floorPlan:addElement')} title={t('floorPlan:addElement')} className={`${TOOL} !inline-grid ${armed ? ON : ''}`}>
              <Shapes className="h-5 w-5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-1rem)] max-sm:!top-full max-sm:right-2">
              <DropdownMenuLabel>{t('floorPlan:addTable')}</DropdownMenuLabel>
              <div className="grid grid-cols-3 gap-1">
                {TABLE_SHAPES.map(({ shape, labelKey }) => (
                  <Piece key={shape} icon={SHAPE_ICON[shape]} label={t(labelKey)} on={armed?.kind === 'table' && armed.shape === shape} disabled={!canAddTable} onSelect={() => onArm({ kind: 'table', shape })} />
                ))}
              </div>
              <DropdownMenuLabel>{t('floorPlan:inspector.element')}</DropdownMenuLabel>
              <div className="grid grid-cols-3 gap-1">
                {ELEMENT_PALETTE.map((p) => (
                  <Piece key={p.type} icon={ELEMENT_ICON[p.icon] ?? Shapes} label={t(p.labelKey)} on={armed?.kind === 'element' && armed.type === p.type} onSelect={() => onArm({ kind: 'element', type: p.type })} />
                ))}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {drawn && (
          <div className="mx-0.5 flex shrink-0 overflow-hidden rounded-lg border border-slate-200 max-lg:ms-auto" role="group" aria-label={t('floorPlan:venue.view')}>
            {(['2d', '3d'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => onChangeView(v)}
                aria-pressed={!split && view === v}
                className={`h-10 px-2.5 text-sm font-semibold sm:px-3 ${!split && view === v ? 'bg-primary-100 text-primary-800' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                {v.toUpperCase()}
              </button>
            ))}
          </div>
        )}
        {drawn && (
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={t('floorPlan:panel.moreTools')} title={t('floorPlan:panel.moreTools')} className={`${TOOL} !inline-grid`}>
              <MoreHorizontal className="h-5 w-5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {more.map(({ icon: Icon, label, onSelect, on, disabled, hint }) => (
                <DropdownMenuItem key={label} onClick={onSelect} disabled={disabled} title={hint} className={on ? 'text-primary-800' : ''}>
                  <Icon className="me-2.5 h-5 w-5 shrink-0" aria-hidden />
                  {label}
                  {on && <span className="ms-auto ps-2" aria-hidden>✓</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Only there while there is something to take back or to keep; on a phone in a row of its own. */}
      {(dirty || canRedo) && (
        <div className="flex shrink-0 items-center gap-1 px-1.5 max-lg:w-full max-lg:border-t max-lg:border-slate-100 max-lg:py-1 lg:border-s lg:border-slate-200 lg:ps-2">
          <button type="button" onClick={onUndo} disabled={!canUndo || saving} aria-label={t('floorPlan:undo')} title={t('floorPlan:undo')} className={TOOL}>
            <Undo2 className="h-5 w-5" aria-hidden />
          </button>
          <button type="button" onClick={onRedo} disabled={!canRedo || saving} aria-label={t('floorPlan:redo')} title={t('floorPlan:redo')} className={TOOL}>
            <Redo2 className="h-5 w-5" aria-hidden />
          </button>
          {dirty && <span className="truncate text-xs text-amber-700 lg:hidden">{t('floorPlan:unsavedChanges')}</span>}
          <button type="button" onClick={onSave} disabled={!dirty || saving} className="btn-main ms-auto h-10 shrink-0 gap-2 px-4 text-sm disabled:opacity-40">
            <Save className="h-4 w-4" aria-hidden />
            {saving ? t('floorPlan:saving') : t('common:app.save')}
          </button>
        </div>
      )}
    </div>
  );
}

function Piece({ icon: Icon, label, on, disabled, onSelect }: { icon: LucideIcon; label: string; on: boolean; disabled?: boolean; onSelect: () => void }) {
  return (
    <DropdownMenuItem onClick={onSelect} disabled={disabled} className={`h-16 flex-col justify-center gap-1 !px-1 text-xs ${on ? 'bg-primary-50 text-primary-800' : ''}`}>
      <Icon className="h-5 w-5" aria-hidden />
      <span className="max-w-full truncate">{label}</span>
    </DropdownMenuItem>
  );
}
