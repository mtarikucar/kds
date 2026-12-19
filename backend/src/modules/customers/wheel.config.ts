/**
 * Çarkıfelek rules (PosSettings.wheelSettings). Slices are drawn on the
 * wheel in order; `weight` is the relative chance. A slice with win=false
 * is "Tekrar dene" (no prize). The server picks the result.
 */
export interface WheelSlice {
  label: string;
  weight: number; // 0-100 relative chance
  win: boolean;
}

export interface WheelConfig {
  enabled: boolean;
  slices: WheelSlice[];
  /** A guest may spin once per this many days (1 = daily). */
  cooldownDays: number;
  /** A won prize must be used within this many days. */
  validDays: number;
}

export const DEFAULT_WHEEL: WheelConfig = {
  enabled: false,
  slices: [
    { label: "%10 indirim", weight: 30, win: true },
    { label: "Tekrar dene", weight: 30, win: false },
    { label: "Çay bizden", weight: 25, win: true },
    { label: "Tatlı bizden", weight: 10, win: true },
    { label: "Tekrar dene", weight: 5, win: false },
  ],
  cooldownDays: 1,
  validDays: 7,
};

const int = (v: unknown, min: number, max: number, d: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
};

export function resolveWheelConfig(raw: unknown): WheelConfig {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const d = DEFAULT_WHEEL;
  let slices: WheelSlice[] = Array.isArray(s.slices)
    ? s.slices
        .filter((x: any) => x && typeof x.label === "string" && x.label.trim())
        .slice(0, 12)
        .map((x: any) => ({
          label: x.label.replace(/\s+/g, " ").trim().slice(0, 40),
          weight: int(x.weight, 0, 100, 0),
          win: x.win !== false,
        }))
    : d.slices;
  if (slices.length < 2 || !slices.some((x) => x.weight > 0)) slices = d.slices;
  return {
    enabled: s.enabled === true,
    slices,
    cooldownDays: int(s.cooldownDays, 1, 90, d.cooldownDays),
    validDays: int(s.validDays, 1, 90, d.validDays),
  };
}

/** Pick a slice index by weight; `r` is uniform in [0, 1). */
export function pickSlice(slices: WheelSlice[], r: number): number {
  const total = slices.reduce((a, x) => a + Math.max(0, x.weight), 0);
  if (total <= 0) return 0;
  let at = r * total;
  for (let i = 0; i < slices.length; i++) {
    at -= Math.max(0, slices[i].weight);
    if (at < 0) return i;
  }
  return slices.length - 1;
}
