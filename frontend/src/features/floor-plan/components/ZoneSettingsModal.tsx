import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Trash2 } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { FloorZone, FloorZoneKind, UpdateFloorZoneDto, type FloorTheme } from '../../../types';
import { DIAGONAL_TOLERANCE, checkDiagonals, upm } from '../venue3d/building';
import { NumberField, ThemePicker } from './VenueFields';

interface Props {
  zone: FloorZone;
  isOpen: boolean;
  onClose: () => void;
  onSave: (dto: UpdateFloorZoneDto) => void;
  onDelete: () => void;
  saving?: boolean;
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="text-xs text-slate-500 mb-1 block">{label}</span>
    {children}
  </label>
);
const inputCls = 'w-full h-9 px-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none';
const toggleCls = (on: boolean) =>
  ['min-h-9 px-2 py-1.5 rounded-lg border text-sm', on ? 'bg-primary-50 border-primary-300 text-primary-700' : 'bg-white border-slate-200 text-slate-600'].join(' ');

/** Backend bounds: canvas size and units per metre. */
const CANVAS = [200, 10000] as const;
const SCALE = [5, 1000] as const;
const clamp = (v: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const optional = (raw: string) => {
  const n = Number(raw.replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(n) ? n : null;
};

export default function ZoneSettingsModal({ zone, isOpen, onClose, onSave, onDelete, saving }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const [name, setName] = useState(zone.name);
  const [kind, setKind] = useState<FloorZoneKind>(zone.kind);
  const [canvas, setCanvas] = useState({ width: zone.canvasWidth, height: zone.canvasHeight });
  const [scale, setScale] = useState(upm(zone));
  // How a new length is read: the hall is bigger than drawn (move the border),
  // or the drawing is right and only its scale was unknown (one known length
  // fixes everything on it).
  const [rescale, setRescale] = useState(false);
  const [gridSize, setGridSize] = useState(zone.gridSize);
  const [level, setLevel] = useState(zone.level);
  const [wallHeight, setWallHeight] = useState(zone.wallHeight);
  const [originX, setOriginX] = useState(zone.originX == null ? '' : String(zone.originX));
  const [originY, setOriginY] = useState(zone.originY == null ? '' : String(zone.originY));
  const [theme, setTheme] = useState<FloorTheme>(zone.theme ?? {});
  const [diagonals, setDiagonals] = useState(['', '']);
  const [backgroundImageUrl, setBg] = useState(zone.backgroundImageUrl ?? '');
  const [backgroundOpacity, setOpacity] = useState(zone.backgroundOpacity);

  const width = canvas.width / scale;
  const depth = canvas.height / scale;
  const setLength = (side: 'width' | 'height', metres: number) => {
    if (rescale) setScale(clamp(canvas[side] / metres, SCALE));
    else setCanvas((c) => ({ ...c, [side]: Math.round(clamp(metres * scale, CANVAS)) }));
  };
  const range = (side: 'width' | 'height') =>
    rescale
      ? { min: Math.ceil((canvas[side] / SCALE[1]) * 100) / 100, max: Math.floor((canvas[side] / SCALE[0]) * 100) / 100 }
      : { min: Math.ceil((CANVAS[0] / scale) * 100) / 100, max: Math.floor((CANVAS[1] / scale) * 100) / 100 };

  const measured = diagonals.map(optional);
  const check =
    measured[0] !== null && measured[1] !== null ? checkDiagonals(width, depth, [measured[0], measured[1]]) : null;
  const sizeChanged =
    canvas.width !== zone.canvasWidth || canvas.height !== zone.canvasHeight || scale !== upm(zone);

  const origin = (raw: string) => {
    const n = optional(raw);
    return n === null ? null : clamp(n, [-500, 500]);
  };

  const submit = () => {
    onSave({
      name: name.trim(),
      kind,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      unitsPerMeter: scale,
      gridSize,
      level,
      wallHeight,
      originX: origin(originX),
      originY: origin(originY),
      theme,
      ...(check?.ok ? { scaleVerified: true } : {}),
      // Only send a real URL (the DTO's @IsUrl would 400 on ""). Clearing an
      // existing background needs coordinated null handling — deferred to P4.
      backgroundImageUrl: backgroundImageUrl.trim() || undefined,
      backgroundOpacity,
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('floorPlan:zoneSettings')} size="md">
      <div className="space-y-4">
        <Field label={t('floorPlan:zone.name')}>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <div>
          <span className="text-xs text-slate-500 mb-1 block">{t('floorPlan:zone.kind')}</span>
          <div className="grid grid-cols-2 gap-2">
            {[FloorZoneKind.INDOOR, FloorZoneKind.OUTDOOR].map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={toggleCls(kind === k)}>
                {t(`floorPlan:zone.${k.toLowerCase()}`)}
              </button>
            ))}
          </div>
        </div>

        <section className="rounded-xl border border-slate-200 p-3 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">{t('floorPlan:zone.measures')}</h3>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setRescale(false)} aria-pressed={!rescale} className={toggleCls(!rescale)}>
              {t('floorPlan:zone.resizeArea')}
            </button>
            <button type="button" onClick={() => setRescale(true)} aria-pressed={rescale} className={toggleCls(rescale)}>
              {t('floorPlan:zone.fixScale')}
            </button>
          </div>
          <p className="text-xs text-slate-500">{t(rescale ? 'floorPlan:zone.fixScaleHint' : 'floorPlan:zone.resizeAreaHint')}</p>
          <div className="grid grid-cols-3 gap-3">
            <NumberField label={t('floorPlan:venue.widthM')} value={round2(width)} {...range('width')} onChange={(v) => setLength('width', v)} />
            <NumberField label={t('floorPlan:venue.depthM')} value={round2(depth)} {...range('height')} onChange={(v) => setLength('height', v)} />
            <NumberField
              label={t('floorPlan:zone.gridCm')}
              value={round2((gridSize / scale) * 100)}
              min={round2((2 / scale) * 100)}
              max={round2((200 / scale) * 100)}
              step={5}
              onChange={(cm) => setGridSize(Math.round(clamp((cm / 100) * scale, [2, 200])))}
            />
          </div>

          <div className="pt-1">
            <p className="text-xs text-slate-500 mb-1.5">{t('floorPlan:zone.diagonalHint')}</p>
            <div className="grid grid-cols-2 gap-3">
              {diagonals.map((value, i) => (
                <Field key={i} label={t('floorPlan:zone.diagonal', { n: i + 1 })}>
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={value}
                    placeholder={Math.hypot(width, depth).toFixed(2)}
                    onChange={(e) => setDiagonals((d) => d.map((x, k) => (k === i ? e.target.value : x)))}
                  />
                </Field>
              ))}
            </div>
            {check ? (
              <p role="status" className={['text-xs mt-2 rounded-lg px-2.5 py-1.5', check.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'].join(' ')}>
                {t(check.ok ? 'floorPlan:zone.diagonalOk' : 'floorPlan:zone.diagonalOff', {
                  a: Math.round(check.errors[0] * 100),
                  b: Math.round(check.errors[1] * 100),
                  limit: DIAGONAL_TOLERANCE * 100,
                })}
              </p>
            ) : (
              zone.scaleVerifiedAt &&
              !sizeChanged && (
                <p className="text-xs mt-2 flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {t('floorPlan:zone.verified')}
                </p>
              )
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 p-3 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">{t('floorPlan:zone.building')}</h3>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label={t('floorPlan:zone.level')} value={level} min={-5} max={50} step={1} integer onChange={setLevel} />
            <NumberField label={t('floorPlan:zone.wallHeight')} value={wallHeight} min={2} max={12} onChange={setWallHeight} />
            <Field label={t('floorPlan:zone.originX')}>
              <input className={inputCls} inputMode="decimal" value={originX} placeholder={t('floorPlan:zone.auto')} onChange={(e) => setOriginX(e.target.value)} />
            </Field>
            <Field label={t('floorPlan:zone.originY')}>
              <input className={inputCls} inputMode="decimal" value={originY} placeholder={t('floorPlan:zone.auto')} onChange={(e) => setOriginY(e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 p-3 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">{t('floorPlan:venue.look')}</h3>
          <ThemePicker theme={theme} onChange={(p) => setTheme((cur) => ({ ...cur, ...p }))} />
        </section>

        <Field label={t('floorPlan:zone.background')}>
          <input className={inputCls} value={backgroundImageUrl} onChange={(e) => setBg(e.target.value)} placeholder="https://…" />
        </Field>
        {backgroundImageUrl.trim() && (
          <Field label={t('floorPlan:zone.opacity', { value: Math.round(backgroundOpacity * 100) })}>
            <input type="range" min={0} max={1} step={0.05} value={backgroundOpacity} onChange={(e) => setOpacity(Number(e.target.value))} className="w-full" />
          </Field>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <button type="button" onClick={onDelete} className="text-sm text-red-600 flex items-center gap-1.5 hover:underline">
            <Trash2 className="w-4 h-4" /> {t('floorPlan:zone.delete')}
          </button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common:app.cancel')}</Button>
            <Button variant="primary" onClick={submit} isLoading={saving} disabled={!name.trim()}>{t('common:app.save')}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
