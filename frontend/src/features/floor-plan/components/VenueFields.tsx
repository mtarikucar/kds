import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FloorMaterial, FloorTheme, FurnitureStyle } from '../../../types';
import { FLOOR_TINT, WALL_COLORS } from '../palette';

const FLOOR_MATERIALS: FloorMaterial[] = ['WOOD', 'TILE', 'STONE', 'CONCRETE', 'GRASS'];

const FURNITURE_STYLES: { id: FurnitureStyle; swatch: string }[] = [
  { id: 'WARM', swatch: '#b7705a' },
  { id: 'DARK', swatch: '#55685d' },
  { id: 'LIGHT', swatch: '#e2c9a2' },
  { id: 'COLORFUL', swatch: '#dba03c' },
];

/** Floor, wall and furniture pickers; also used by the zone settings. */
export function ThemePicker({ theme, onChange }: { theme: FloorTheme; onChange: (patch: FloorTheme) => void }) {
  const { t } = useTranslation(['floorPlan']);
  const chip = (active: boolean) =>
    [
      'h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5',
      active ? 'bg-primary-50 border-primary-300 text-primary-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
    ].join(' ');
  const dot = (color: string) => (
    <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ background: color }} aria-hidden="true" />
  );
  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs text-slate-500 mb-1">{t('floorPlan:venue.floorMaterial')}</div>
        <div className="flex flex-wrap gap-1.5">
          {FLOOR_MATERIALS.map((m) => (
            <button key={m} type="button" aria-pressed={theme.floor === m} onClick={() => onChange({ floor: m })} className={chip(theme.floor === m)}>
              {dot(FLOOR_TINT[m])} {t(`floorPlan:venue.materials.${m}`)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-xs text-slate-500 mb-1">{t('floorPlan:venue.furniture')}</div>
        <div className="flex flex-wrap gap-1.5">
          {FURNITURE_STYLES.map((f) => (
            <button key={f.id} type="button" aria-pressed={theme.furniture === f.id} onClick={() => onChange({ furniture: f.id })} className={chip(theme.furniture === f.id)}>
              {dot(f.swatch)} {t(`floorPlan:venue.furnitureStyles.${f.id}`)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-xs text-slate-500 mb-1">{t('floorPlan:venue.wallColor')}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {WALL_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${t('floorPlan:venue.wallColor')} ${c}`}
              aria-pressed={theme.wall === c}
              onClick={() => onChange({ wall: c })}
              style={{ background: c }}
              className={['w-8 h-8 rounded-lg border-2', theme.wall === c ? 'border-primary-500' : 'border-white ring-1 ring-slate-200'].join(' ')}
            />
          ))}
          <input
            type="color"
            value={theme.wall ?? WALL_COLORS[0]}
            onChange={(e) => onChange({ wall: e.target.value })}
            aria-label={t('floorPlan:venue.customColor')}
            title={t('floorPlan:venue.customColor')}
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white p-0.5"
          />
        </div>
      </div>
    </div>
  );
}

/** Number box that lets the field be empty while typing and settles on blur. */
export function NumberField({
  label, value, min, max, step = 0.1, integer = false, onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  integer?: boolean;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const settle = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return null;
    const c = Math.min(max, Math.max(min, n));
    return integer ? Math.round(c) : Math.round(c * 100) / 100;
  };
  return (
    <label className="block min-w-0">
      <span className="text-xs text-slate-500 mb-1 block truncate">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          // Preview as soon as the number makes sense; clamp only on blur, so
          // typing "12" is not fought at "1".
          if (e.target.value !== '' && n >= min && n <= max) onChange(settle(e.target.value)!);
        }}
        onBlur={() => {
          if (draft !== null) {
            const v = settle(draft);
            if (v !== null) onChange(v);
          }
          setDraft(null);
        }}
        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none"
      />
    </label>
  );
}
