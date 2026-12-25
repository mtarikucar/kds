import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Pencil, Trash2, Undo2 } from 'lucide-react';
import { FloorZone, TableShape, TableStatus } from '../../../types';
import { getTableStatusConfig, getTableStatusLabel } from '../../../lib/tableStatus';
import type { EditorElement, EditorTable, GeometryPatch, Selection } from '../floorEditorStore';
import { TABLE_SHAPES } from '../constants';

interface Props {
  selection: Selection[];
  tables: Record<string, EditorTable>;
  elements: Record<string, EditorElement>;
  zones: FloorZone[];
  onSetTableShape: (id: string, shape: TableShape) => void;
  onSetElementLabel: (id: string, label: string) => void;
  onSetTableGeometry: (id: string, patch: GeometryPatch) => void;
  onSetElementGeometry: (id: string, patch: GeometryPatch) => void;
  onMoveTableToZone: (tableId: string, zoneId: string) => void;
  onDuplicateElements: () => void;
  onDeleteSelected: () => void;
  onSetStatus: (tableId: string, status: TableStatus) => void;
  /** Number and seats. */
  onEditTable: (table: EditorTable) => void;
  /** Gone for good, unlike `onDeleteSelected`, which only takes a table off the plan. */
  onDeleteTable: (table: EditorTable) => void;
}

/**
 * Numeric geometry input that commits on blur AND Enter. While focused it
 * holds a local draft; unfocused it derives from the prop, so a store-side
 * clamp always wins over whatever was typed.
 */
function GeoField({
  label, value, onCommit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    setDraft(null);
    // Compare with what was shown: 1.234 m displays as 1.23, and leaving the
    // field untouched must not round the table's size.
    if (Number.isFinite(n) && n !== Math.round(value * 100) / 100) onCommit(n);
  };
  return (
    <label className="block">
      <span className="text-xs text-slate-500 mb-0.5 block">{label}</span>
      <input
        type="number"
        step="any"
        value={draft ?? String(Math.round(value * 100) / 100)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => setDraft(String(Math.round(value * 100) / 100))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="w-full h-8 px-2 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none"
      />
    </label>
  );
}

function GeometryFields({
  x, y, width, height, rotation, unitsPerMeter, onPatch,
}: {
  x: number; y: number; width: number; height: number; rotation: number;
  /** Fields read and write metres; the plan itself keeps design units. */
  unitsPerMeter: number;
  onPatch: (patch: GeometryPatch) => void;
}) {
  const { t } = useTranslation(['floorPlan']);
  return (
    <details>
      <summary className="cursor-pointer py-1 text-xs text-slate-500 hover:text-slate-900">{t('floorPlan:inspector.geometry.title')}</summary>
      <div className="mt-1 grid grid-cols-2 gap-1.5">
        <GeoField label={t('floorPlan:inspector.geometry.x')} value={x / unitsPerMeter} onCommit={(v) => onPatch({ x: v * unitsPerMeter })} />
        <GeoField label={t('floorPlan:inspector.geometry.y')} value={y / unitsPerMeter} onCommit={(v) => onPatch({ y: v * unitsPerMeter })} />
        <GeoField label={t('floorPlan:inspector.geometry.width')} value={width / unitsPerMeter} onCommit={(v) => onPatch({ width: v * unitsPerMeter })} />
        <GeoField label={t('floorPlan:inspector.geometry.height')} value={height / unitsPerMeter} onCommit={(v) => onPatch({ height: v * unitsPerMeter })} />
        <GeoField label={t('floorPlan:inspector.geometry.rotation')} value={rotation} onCommit={(v) => onPatch({ rotation: v })} />
      </div>
    </details>
  );
}

/**
 * What is selected on the plan and everything that can be done with it. A table
 * has its number in the row or the sheet around this, so it is not repeated.
 */
export default function InspectorPanel({
  selection, tables, elements, zones,
  onSetTableShape, onSetElementLabel, onSetTableGeometry, onSetElementGeometry,
  onMoveTableToZone, onDuplicateElements, onDeleteSelected,
  onSetStatus, onEditTable, onDeleteTable,
}: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const scaleOf = (zoneId: string | null) => zones.find((z) => z.id === zoneId)?.unitsPerMeter || 100;

  if (selection.length === 0) return null;

  if (selection.length > 1) {
    const hasElement = selection.some((s) => s.kind === 'element');
    return (
      <div className="p-3 space-y-3">
        <div className="text-sm text-slate-600">{t('floorPlan:inspector.multi', { count: selection.length })}</div>
        {hasElement && (
          <button type="button" onClick={onDuplicateElements} className="w-full h-9 rounded-lg border border-slate-200 text-slate-600 text-sm flex items-center justify-center gap-2 hover:bg-slate-50">
            <Copy className="w-4 h-4" /> {t('floorPlan:inspector.duplicate')}
          </button>
        )}
        <button type="button" onClick={onDeleteSelected} className="w-full h-9 rounded-lg border border-red-200 text-red-600 text-sm flex items-center justify-center gap-2 hover:bg-red-50">
          <Trash2 className="w-4 h-4" /> {t('floorPlan:inspector.removeSelected')}
        </button>
      </div>
    );
  }

  const sel = selection[0];
  if (sel.kind === 'table') {
    const table = tables[sel.id];
    if (!table) return null;
    return (
      <div className="p-3 space-y-3">
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t('floorPlan:panel.setStatus')}>
          {(Object.values(TableStatus) as TableStatus[]).map((status) => {
            const on = table.status === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={on}
                disabled={on}
                onClick={() => onSetStatus(table.id, status)}
                className={`h-10 min-w-0 truncate rounded-lg border px-1 text-xs ${
                  on ? `${getTableStatusConfig(status).chip} font-semibold` : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {getTableStatusLabel(status, t)}
              </button>
            );
          })}
        </div>
        <div>
          <div className="text-xs text-slate-500 mb-1.5">{t('floorPlan:inspector.shape')}</div>
          <div className="grid grid-cols-3 gap-1.5">
            {TABLE_SHAPES.map((s) => (
              <button
                key={s.shape}
                type="button"
                onClick={() => onSetTableShape(table.id, s.shape)}
                className={[
                  'h-9 rounded-lg border text-xs transition-colors',
                  table.tableShape === s.shape ? 'bg-primary-50 border-primary-300 text-primary-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
                ].join(' ')}
              >
                {t(s.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <GeometryFields
          x={table.posX}
          y={table.posY}
          width={table.width}
          height={table.height}
          rotation={table.rotation}
          unitsPerMeter={scaleOf(table.zoneId)}
          onPatch={(patch) => onSetTableGeometry(table.id, patch)}
        />
        {zones.length > 0 && (
          <div>
            <label className="text-xs text-slate-500 mb-1.5 block">{t('floorPlan:inspector.moveToZone')}</label>
            <select
              value={table.zoneId ?? ''}
              onChange={(e) => {
                if (e.target.value && e.target.value !== table.zoneId) onMoveTableToZone(table.id, e.target.value);
              }}
              className="w-full h-9 px-2 rounded-lg border border-slate-200 text-sm bg-white focus:border-primary-400 focus:outline-none"
            >
              {table.zoneId === null && <option value="">—</option>}
              {zones.map((z) => (
                <option key={z.id} value={z.id}>{z.name}</option>
              ))}
            </select>
          </div>
        )}
        <div className="flex gap-1.5">
          <button type="button" onClick={() => onEditTable(table)} className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50">
            <Pencil className="h-4 w-4" /> {t('common:admin.editTable')}
          </button>
          <button
            type="button"
            onClick={() => onDeleteTable(table)}
            aria-label={t('common:admin.deleteTable')}
            title={t('common:admin.deleteTable')}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
        {table.zoneId && (
          <button
            type="button"
            onClick={onDeleteSelected}
            title={t('floorPlan:inspector.unplaceHint')}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <Undo2 className="h-4 w-4" /> {t('floorPlan:inspector.unplaceTable')}
          </button>
        )}
      </div>
    );
  }

  const el = elements[sel.id];
  if (!el) return null;
  const labelable = ['TEXT', 'BAR', 'KITCHEN', 'DECOR'].includes(el.type);
  return (
    <div className="p-3 space-y-3">
      <div>
        <div className="text-xs text-slate-400 ">{t('floorPlan:inspector.element')}</div>
        <div className="text-lg font-semibold text-slate-900">{t(`floorPlan:elements.${el.type.toLowerCase()}`)}</div>
      </div>
      {labelable && (
        <div>
          <label className="text-xs text-slate-500 mb-1.5 block">{t('floorPlan:inspector.label')}</label>
          <input
            value={el.label ?? ''}
            onChange={(e) => onSetElementLabel(el.id, e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none"
            placeholder={t('floorPlan:inspector.labelPlaceholder')}
          />
        </div>
      )}
      <GeometryFields
        x={el.x}
        y={el.y}
        width={el.width}
        height={el.height}
        rotation={el.rotation}
        unitsPerMeter={scaleOf(el.zoneId)}
        onPatch={(patch) => onSetElementGeometry(el.id, patch)}
      />
      <button type="button" onClick={onDuplicateElements} className="w-full h-9 rounded-lg border border-slate-200 text-slate-600 text-sm flex items-center justify-center gap-2 hover:bg-slate-50">
        <Copy className="w-4 h-4" /> {t('floorPlan:inspector.duplicate')}
      </button>
      <button type="button" onClick={onDeleteSelected} className="w-full h-9 rounded-lg border border-red-200 text-red-600 text-sm flex items-center justify-center gap-2 hover:bg-red-50">
        <Trash2 className="w-4 h-4" /> {t('floorPlan:inspector.deleteElement')}
      </button>
    </div>
  );
}
