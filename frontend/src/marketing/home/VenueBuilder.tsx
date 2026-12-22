import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Beer, Coffee, Minus, Pizza, Plus, UtensilsCrossed } from "lucide-react";
import { toZones } from "../../features/floor-plan/venue3d/previewZones";
import Venue3D from "../../features/floor-plan/venue3d/Venue3D";
import { generateVenue, type FloorSpec, type VenueTemplate } from "../../features/floor-plan/venue3d/venueGenerator";
import { FloorZoneKind } from "../../types";
import { display } from "../theme";

/**
 * The quick setup a customer gets inside the product, minus the saving: same
 * generator, same 3D renderer. What the visitor sees here is what their own
 * account draws.
 */
const KINDS: { id: VenueTemplate; name: string; icon: typeof Coffee }[] = [
  { id: "CAFE", name: "Kafe", icon: Coffee },
  { id: "RESTAURANT", name: "Restoran", icon: UtensilsCrossed },
  { id: "FASTFOOD", name: "Fast food", icon: Pizza },
  { id: "BAR", name: "Bar", icon: Beer },
];
const FLOOR_NAMES = ["Zemin kat", "1. kat", "2. kat"];

function floorsFor(tables: number, storeys: number, garden: boolean): FloorSpec[] {
  const outside = garden ? Math.max(2, Math.round(tables * 0.25)) : 0;
  const inside = tables - outside;
  const floors = Array.from({ length: storeys }, (_, i): FloorSpec => {
    const count = Math.floor(inside / storeys) + (i < inside % storeys ? 1 : 0);
    // Room for the tables, the counter and the way between them.
    const area = 34 + (inside / storeys) * 5.6;
    const depth = Math.round(Math.sqrt(area / 1.35));
    return {
      name: FLOOR_NAMES[i], kind: FloorZoneKind.INDOOR, level: i,
      width: Math.round(area / depth), depth, tableCount: count,
    };
  });
  if (garden) {
    floors.push({
      name: "Bahçe", kind: FloorZoneKind.OUTDOOR, level: 0,
      width: floors[0].width, depth: Math.max(4, Math.round((outside * 6) / floors[0].width) + 2), tableCount: outside,
    });
  }
  return floors;
}

function Stepper({ label, value, min, max, onChange }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void;
}) {
  const button =
    "grid h-12 w-12 place-items-center rounded-xl bg-white/15 transition hover:bg-white/25 disabled:opacity-40";
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="font-semibold">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" className={button} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`${label}: azalt`}>
          <Minus className="h-5 w-5" />
        </button>
        <output style={display} className="w-12 text-center text-2xl font-bold tabular-nums">
          {value}
        </output>
        <button type="button" className={button} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${label}: artır`}>
          <Plus className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

export default function VenueBuilder() {
  const [kind, setKind] = useState<VenueTemplate>("CAFE");
  const [tables, setTables] = useState(14);
  const [storeys, setStoreys] = useState(1);
  const [garden, setGarden] = useState(true);

  const wish = useDeferredValue(useMemo(() => ({ kind, tables, storeys, garden }), [kind, tables, storeys, garden]));
  const zones = useMemo(() => {
    const made = generateVenue({
      template: wish.kind,
      floors: floorsFor(wish.tables, wish.storeys, wish.garden),
      unplaced: [],
      takenNumbers: [],
    });
    return toZones(made.floors, made.adopted);
  }, [wish]);

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-10">
      <div className="order-2 flex flex-col gap-5 lg:order-1">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="İşletme türü">
          {KINDS.map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={kind === id}
              onClick={() => setKind(id)}
              className={`flex min-h-[52px] items-center gap-2 rounded-xl px-3 font-semibold transition ${
                kind === id ? "bg-[#ffd23f] text-[#2c1226]" : "bg-white/15 hover:bg-white/25"
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" /> {name}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="flex items-baseline justify-between font-semibold">
            Masa sayısı
            <output style={display} className="text-3xl font-bold tabular-nums">
              {tables}
            </output>
          </span>
          <input
            id="venue-tables"
            type="range"
            min={6}
            max={60}
            value={tables}
            onChange={(e) => setTables(Number(e.target.value))}
            className="mt-2 h-8 w-full cursor-pointer accent-[#ffd23f]"
          />
        </label>
        <Stepper label="Kat sayısı" value={storeys} min={1} max={3} onChange={setStoreys} />
        <label className="flex min-h-[48px] cursor-pointer items-center justify-between font-semibold">
          Bahçe veya teras
          <input
            id="venue-garden"
            type="checkbox"
            checked={garden}
            onChange={(e) => setGarden(e.target.checked)}
            className="h-6 w-6 cursor-pointer rounded accent-[#ffd23f]"
          />
        </label>
        <Link
          to="/register"
          className="mt-auto inline-flex min-h-[56px] items-center justify-center gap-2 rounded-2xl bg-white px-6 text-lg font-semibold text-[#2c1226] transition hover:bg-[#ffe3c8]"
        >
          14 gün ücretsiz dene <ArrowRight className="h-5 w-5" />
        </Link>
      </div>
      <div className="relative order-1 h-[36svh] min-h-[17rem] overflow-hidden rounded-3xl lg:order-2 lg:h-[34rem]">
        <Venue3D
          zones={zones}
          focusZoneId={null}
          fallback={
            <div className="grid h-full place-items-center bg-white/10 px-6 text-center">
              Bu cihaz 3D çizemiyor. Hesabınızda aynı planı 2D olarak görürsünüz.
            </div>
          }
        />
      </div>
    </div>
  );
}
