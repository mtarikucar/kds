import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  fetchWheel,
  spinWheel,
  type GuestWheel,
  type SpinResult,
} from '../../features/stampCard/guestStampCard';

const PALETTE = ['#f97316', '#0ea5e9', '#22c55e', '#eab308', '#a855f7', '#ef4444'];
const SPIN_MS = 4200;

/** Point on the circle for an angle in degrees, 0° = top, clockwise. */
const pt = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
};

/**
 * "QR'ı okut, çarkı çevir": the guest spins, the server decides the slice,
 * the wheel animates to it, a win shows the prize code for the till.
 */
export default function SpinWheel({
  tenantId,
  sessionId,
  color,
  onHasWheel,
}: {
  tenantId: string;
  sessionId: string | null;
  color: string;
  onHasWheel?: (has: boolean) => void;
}) {
  const { t, i18n } = useTranslation('common');
  const [wheel, setWheel] = useState<GuestWheel | null>(null);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<SpinResult | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    let alive = true;
    fetchWheel(tenantId)
      .then((w) => {
        if (!alive) return;
        setWheel(w.enabled ? w : null);
        onHasWheel?.(!!w.enabled);
      })
      .catch(() => onHasWheel?.(false));
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [tenantId, onHasWheel]);

  if (!wheel?.slices?.length) return null;
  const slices = wheel.slices;
  const n = slices.length;
  const seg = 360 / n;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const waitUntil = result?.nextSpinAt ?? wheel.nextSpinAt ?? null;
  const locked = !!waitUntil && new Date(waitUntil) > new Date();

  const spin = async () => {
    if (spinning || locked) return;
    setSpinning(true);
    setResult(null);
    try {
      const r = await spinWheel(tenantId, sessionId);
      // Land the middle of slice r.index under the top pointer, after 5 turns.
      const target = 360 - (r.index * seg + seg / 2);
      const base = rotation - (rotation % 360);
      setRotation(base + 5 * 360 + target);
      timer.current = setTimeout(() => {
        setResult(r);
        setSpinning(false);
        fetchWheel(tenantId).then((w) => w.enabled && setWheel(w)).catch(() => {});
      }, SPIN_MS);
    } catch (e: any) {
      setSpinning(false);
      const next = e?.response?.data?.actionable?.nextSpinAt;
      if (next) setWheel((w) => (w ? { ...w, nextSpinAt: next } : w));
      toast.error(getApiErrorMessage(e, t('wheel.failed')));
    }
  };

  return (
    <section className="mb-4 rounded-2xl bg-white p-5 shadow-md" aria-labelledby="wheel-title">
      <h2 id="wheel-title" className="text-lg font-bold text-slate-900">
        {t('wheel.title')}
      </h2>
      <p className="mb-4 text-sm text-slate-600">
        {wheel.cooldownDays === 1
          ? t('wheel.subtitleDaily')
          : t('wheel.subtitle', { count: wheel.cooldownDays })}
      </p>

      <div className="relative mx-auto aspect-square w-full max-w-[280px]">
        {/* pointer */}
        <div
          className="absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-1"
          style={{
            width: 0,
            height: 0,
            borderLeft: '12px solid transparent',
            borderRight: '12px solid transparent',
            borderTop: `22px solid ${color}`,
          }}
          aria-hidden
        />
        <svg
          viewBox="0 0 200 200"
          className="h-full w-full drop-shadow"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(0.17, 0.67, 0.12, 0.99)` : 'none',
          }}
          role="img"
          aria-label={slices.map((s) => s.label).join(', ')}
        >
          {slices.map((s, i) => {
            const [x1, y1] = pt(98, i * seg);
            const [x2, y2] = pt(98, (i + 1) * seg);
            const mid = i * seg + seg / 2;
            const [tx, ty] = pt(62, mid);
            return (
              <g key={i}>
                <path
                  d={`M100,100 L${x1},${y1} A98,98 0 ${seg > 180 ? 1 : 0},1 ${x2},${y2} Z`}
                  fill={PALETTE[i % PALETTE.length]}
                  stroke="#fff"
                  strokeWidth="1.5"
                />
                <text
                  x={tx}
                  y={ty}
                  fill="#fff"
                  fontSize={n > 8 ? 7 : 9}
                  fontWeight="700"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${mid}, ${tx}, ${ty})`}
                >
                  {s.label.length > 16 ? `${s.label.slice(0, 15)}…` : s.label}
                </text>
              </g>
            );
          })}
          <circle cx="100" cy="100" r="14" fill="#fff" stroke={color} strokeWidth="3" />
        </svg>
      </div>

      <div aria-live="polite" className="mt-4 space-y-2 text-center">
        {result && (
          result.win ? (
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="font-semibold text-emerald-800">{t('wheel.won', { prize: result.label })}</p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.2em] text-slate-900">{result.code}</p>
              {result.expiresAt && (
                <p className="text-xs text-slate-600">
                  {t('wheel.showAtTill', { date: fmt(result.expiresAt) })}
                </p>
              )}
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 p-3 text-slate-700">{t('wheel.noLuck')}</p>
          )
        )}
        <button
          type="button"
          onClick={spin}
          disabled={spinning || locked}
          className="w-full rounded-xl py-3 font-semibold text-white disabled:opacity-60"
          style={{ backgroundColor: color }}
        >
          {spinning ? t('wheel.spinning') : t('wheel.spin')}
        </button>
        {locked && !spinning && waitUntil && (
          <p className="text-xs text-slate-500">{t('wheel.nextAt', { date: fmt(waitUntil) })}</p>
        )}
      </div>

      {!!wheel.prizes?.length && !result && (
        <div className="mt-4 space-y-1">
          <p className="text-sm font-medium text-slate-800">{t('wheel.myPrizes')}</p>
          {wheel.prizes.map((p) => (
            <div key={p.code} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span>{p.prizeLabel}</span>
              <span className="font-mono font-bold tracking-widest">{p.code}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
