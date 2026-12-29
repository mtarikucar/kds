import * as THREE from 'three';
import { FloorElementType, FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../../types';
import type { AlertKind } from '../../venueAlerts';
import type { Arrangement, ShownZone, ZoneMode } from '../arrange';
import { elementCenter, upm, type PlacedZone } from '../building';
import { CALL_COLOR, CHIP, PIN, SELECTED, drawChip, drawName, drawPin, drawSign, typefaceReady, type Chip } from '../labels';
import { StoreyLife, type Figure } from '../life';
import { FINE, LAMPS, LightMaker, PIECE, PLAIN, ROUGH, WALLS, type Lamp, type LightCare, type LightJob, type LightOrder, type Shade } from './light';
import { Glows, Labels, Rings, lettering, type Ring, type Written } from './marks';
import type { LightSet, LitModel } from './model';
import { mood, setMood } from './mood';
import type { Outside } from './outside';
import { Crowd, type PeopleShapes, type Place } from './people';
import { buildRoom, styleOf, type RoomModel, type RoomOptions, type TableModel } from './room';
import type { Cover } from './spread';
import { Storey, areaOf, joinsOf, type RoomIn } from './storey';
import type { Site } from './street';
import { Wares, waresKey } from './wares';

/** Everything there is to see of one venue, and what moves in it. */

export interface VenueState {
  /** Every zone where it stands in the building. */
  placed: PlacedZone[];
  arrangement: Arrangement;
  /** People move about; otherwise only guests who sit still. */
  alive: boolean;
  name?: string;
  /** How tall that name may stand, metres; as in the panel when left out. */
  nameHeight?: number;
  selectedIds?: ReadonlySet<string>;
  alerts?: ReadonlyMap<string, AlertKind>;
  /** What a calling table wants, in a word. */
  callText?: Partial<Record<AlertKind, string>>;
  /** How an amount is written. */
  money?: (amount: number) => string;
  /** The page itself writes over the tables; here only those that matter just now are marked. */
  mute?: boolean;
  /**
   * A room that is still being furnished: the tables that stand already, and
   * `GREEN`, `LAMPS` and `STAFF` once those are there. Everything without it.
   */
  built?: ReadonlySet<string>;
  /** The last guest of a table has sat down, or its food is there. */
  onNews?: (what: 'seated' | 'served', table: string) => void;
}
export const STAFF = '*staff';

interface RoomView {
  shown: ShownZone;
  zone: FloorZone;
  model: RoomModel;
  /** Same furniture, latest status. */
  tables: TableModel[];
  /** Nobody sees into a storey with its lid on. */
  inside: boolean;
}

interface StoreyView {
  key: string;
  level: number;
  storey: Storey;
  mode: ZoneMode;
  /** Where it is, and where it is going. */
  y: number;
  to: number;
  rooms: RoomView[];
  /** Its people, and where they are. */
  life: StoreyLife | null;
  place: Place;
  wares: Wares;
  ware: string;
  letters: THREE.Mesh | null;
  name: string;
  /** Which walls and pieces should stand, by number. */
  want: number[];
  /** How fast a piece is growing. */
  speed: number[];
  /** Its walls come up out of the floor. */
  rises: boolean;
}

/** Light that is being worked out. */
interface Bake {
  /** Whatever it is for still stands as it did when the work began. */
  holds: () => boolean;
  /** Puts it on show. */
  done: () => void;
  /** Throws it away. */
  drop: () => void;
}

/** Builds a street around a ground storey, a piece at a time. */
export type StreetBuilder = (site: Site) => Generator<undefined, Outside>;

/** The name on top of the wall, from the feet of its rail to the air above the letters. */
const NAME_HEIGHT = 0.8;
/** Around a table: what still counts as touching it. */
const REACH = 0.46;
const SPARE = 4;
/** Metres from the edge of a rectangle within which a door leads out of it. */
const AT_EDGE = 0.8;
/** How far the halo of a street lamp reaches, metres. */
const HALO = 0.8;

/** What a street has to know of the storey it runs past. */
function siteOf(zones: PlacedZone[]): Site {
  const foot = areaOf(zones);
  const doors = zones.flatMap((p) => p.zone.elements.filter((e) => e.type === FloorElementType.DOOR).flatMap((e) => {
    const c = elementCenter(e);
    const k = upm(p.zone);
    return foot.z1 - (p.y + c.y / k) < AT_EDGE ? [p.x + c.x / k] : [];
  }));
  const main = [...zones].sort((a, b) => b.width * b.depth - a.width * a.depth)[0];
  const { wood, dark, leg, chair, bench, front } = styleOf(main.zone);
  return { foot, doors, finish: { wood, dark, leg, chair, bench, front } };
}

const shapeOf = (z: FloorZone) => JSON.stringify([
  z.canvasWidth, z.canvasHeight, z.unitsPerMeter, z.wallHeight, z.theme, z.level, z.kind,
  z.elements.map((e) => [e.type, e.x, e.y, e.width, e.height, e.rotation, e.label, e.style?.fill, e.style?.height]),
  z.tables.map((t) => [t.id, t.posX, t.posY, t.width, t.height, t.rotation, t.tableShape, t.capacity]),
]);

export class VenueScene {
  readonly root = new THREE.Scene();
  private state: VenueState | null = null;
  private rooms = new Map<string, { key: string; model: RoomModel }>();
  /** People by storey; they stay where they are when somebody looks at another one for a moment. */
  private lives = new Map<number, { key: string; life: StoreyLife }>();
  private storeys: StoreyView[] = [];
  /** Storeys that were on show a moment ago, light and all. */
  private spare = new Map<string, Storey>();
  private rings = new Rings();
  private labels = new Labels();
  private glows = new Glows();
  private crowd: Crowd | null = null;
  private surfaces: THREE.DataArrayTexture | null = null;
  private maker: LightMaker;
  private bake: Bake | null = null;
  /** Light for people, on its way back from the graphics chip. */
  private waiting: { look: ReturnType<LightMaker['read']>; model: LitModel }[] = [];
  private builder: StreetBuilder | null = null;
  /** What runs past the storey on the ground; null where no street belongs. */
  private site: { key: string; is: Site } | null = null;
  private building: { key: string; steps: Generator<undefined, Outside> } | null = null;
  private outside: { key: string; is: Outside } | null = null;
  private hovered: string | null = null;
  private written: Written[] = [];
  private captioned = 1;
  private stale = true;
  /** From the venue towards the viewer. */
  private dir = new THREE.Vector3(0.624, 0.469, 0.624);
  private sector = 0;
  private born = true;
  /** People are big enough on the screen for their good clothes. */
  private near = false;
  /** Nobody looks at the picture yet: the good light is worked on at once, without a quick one before it. */
  unseen = false;
  /** Seconds since the start: its own, whatever other venues are on the page. */
  private time = 0;
  private evening = 0;

  /** `plain`: for weak devices. */
  constructor(gl: THREE.WebGLRenderer, private plain: boolean) {
    this.maker = new LightMaker(gl, plain ? 1024 : 1536);
    this.root.matrixWorldAutoUpdate = true;
    this.root.add(this.rings.mesh, this.glows.mesh, this.labels.mesh);
    void typefaceReady().then(() => {
      this.labels.redraw(this.written, this.stacked);
      this.letters();
    });
  }

  private get stacked() {
    return this.storeys.some((s) => s.mode === 'stacked');
  }

  /** What had to be loaded: people, and what things are made of. The scene disposes of the latter. */
  populate(shapes: PeopleShapes, surfaces: THREE.DataArrayTexture) {
    this.crowd?.dispose();
    this.surfaces?.dispose();
    this.surfaces = surfaces;
    this.crowd = new Crowd(shapes);
    this.root.add(this.crowd.group);
    this.stale = true;
  }

  /** Takes over the plan and the latest state of the tables. */
  set(next: VenueState) {
    const before = this.state;
    this.state = next;
    if (before?.placed !== next.placed || before.arrangement !== next.arrangement || before.alive !== next.alive) this.build(next);
    this.sync(next);
    if (before?.name !== next.name) this.letters();
    this.stale = true;
  }

  // ---- plan ---------------------------------------------------------------

  private build(s: VenueState) {
    const { shown, street } = s.arrangement;
    const ground = street && siteOf(shown.map((z) => z.placed).filter((p) => p.zone.level === 0));
    this.site = ground ? { key: JSON.stringify(ground), is: ground } : null;
    const levels = [...new Set(shown.map((z) => z.placed.zone.level))].sort((a, b) => a - b);
    const top = Math.max(...s.placed.map((p) => p.zone.level));
    const used = new Set<string>();
    const old = new Map(this.storeys.map((v) => [v.level, v]));
    const views = levels.map((level): StoreyView => {
      const here = shown.filter((z) => z.placed.zone.level === level);
      const hasAbove = top > level;
      const shapes = here.map((z) => shapeOf(z.placed.zone));
      const walls = Math.floor((WALLS - 1) / here.length);
      const crowded = here.reduce((n, z) => n + z.placed.zone.tables.length, 0) > 50;
      const rooms = here.map(({ placed, mode }, i): RoomIn => {
        const joins = joinsOf(placed, here.map((z) => z.placed));
        return { placed, mode, room: this.room(placed.zone, `${shapes[i]}${hasAbove}${walls}${!!s.built}${joins}${crowded}`, { hasAbove, walls, pieces: !!s.built, joins, crowded }) };
      });
      const key = JSON.stringify([here.map((z, i) => [shapes[i], z.placed.x, z.placed.y, z.mode === 'closed', hasAbove]), level === levels[0], walls, !!s.built]);
      const { mode, y } = here[0];
      const was = old.get(level);
      let storey: Storey;
      if (was?.key === key) storey = was.storey;
      else {
        const kept = this.spare.get(key);
        this.spare.delete(key);
        storey = kept ?? new Storey(rooms, level === levels[0]);
      }
      used.add(key);
      const at = was ? was.y : y + (this.born ? 0 : 2.6);
      const view: StoreyView = {
        key, level, storey, mode, to: y, y: at, rooms: [], wares: was?.wares ?? new Wares(), ware: '', letters: null, name: '',
        want: was?.key === key ? was.want : [], speed: [], rises: s.alive && mode !== 'closed' && (!was || was.mode === 'closed'),
        life: null, place: { x: 0, y: at, z: 0, light: () => undefined },
      };
      if (was && was.key === key) {
        view.letters = was.letters;
        view.name = was.name;
      }
      view.rooms = rooms.map(({ placed, room }, i) => ({
        shown: here[i], zone: placed.zone, model: room, tables: room.tables, inside: mode !== 'closed' || placed.zone.kind === FloorZoneKind.OUTDOOR,
      }));
      this.inhabit(view, s);
      return view;
    });
    // What is no longer on show is kept for a while: people go back and forth between storeys.
    for (const v of this.storeys) {
      this.root.remove(v.storey.group);
      const stays = views.find((w) => w.level === v.level);
      if (!stays) v.wares.dispose();
      if (!used.has(v.key)) {
        if (v.letters) v.storey.group.remove(v.letters);
        this.spare.set(v.key, v.storey);
      }
    }
    for (const [key, spare] of [...this.spare].slice(0, Math.max(0, this.spare.size - SPARE))) {
      this.forget(spare);
      spare.dispose();
      this.spare.delete(key);
    }
    this.storeys = views;
    for (const v of views) {
      this.root.add(v.storey.group);
      v.storey.group.add(v.wares.mesh);
      v.storey.group.position.y = v.y;
    }
    for (const level of [...this.lives.keys()]) if (!levels.includes(level)) this.lives.delete(level);
    const all = new Set(s.placed.map((p) => p.zone.id));
    for (const id of [...this.rooms.keys()]) if (!all.has(id)) this.rooms.delete(id);
    this.letters();
    this.glow();
    this.fold(0);
    for (const v of views) {
      if (old.get(v.level)?.key === v.key) continue;
      v.want.forEach((up, i) => {
        v.storey.open[i] = v.storey.material.uniforms.uOpen.value[i] = v.rises && v.storey.walls[i] ? 0 : up;
      });
    }
    this.born = false;
  }

  private room(zone: FloorZone, key: string, opts: RoomOptions): RoomModel {
    const kept = this.rooms.get(zone.id);
    if (kept?.key === key) return kept.model;
    const model = buildRoom(zone, opts);
    this.rooms.set(zone.id, { key, model });
    return model;
  }

  /** Puts people into the rooms of a storey one can look into. */
  private inhabit(v: StoreyView, { alive }: Pick<VenueState, 'alive'>) {
    const rooms = v.rooms.filter((r) => r.inside);
    if (!rooms.length) {
      this.lives.delete(v.level);
      return;
    }
    const x0 = Math.min(...rooms.map((r) => r.shown.placed.x));
    const z0 = Math.min(...rooms.map((r) => r.shown.placed.y));
    const key = `${alive}${v.key}`;
    const kept = this.lives.get(v.level);
    v.life = kept?.key === key ? kept.life : new StoreyLife(rooms.map(({ zone, model, shown: { placed: p } }) => {
      const [x, z] = [p.x - x0, p.y - z0];
      return { zone, x, z, tables: model.tables.map((t) => ({ id: t.table.id, x: x + t.x, z: z + t.z, seats: t.seats.map((q) => ({ ...q, x: x + q.x, z: z + q.z })) })) };
    }), !alive);
    v.life.tell = (what, table) => {
      if (what === 'served') this.lay(v);
      this.state?.onNews?.(what, table);
    };
    this.lives.set(v.level, { key, life: v.life });
    const { field } = v.storey;
    v.place = {
      x: x0, y: v.y, z: z0,
      // Who comes in from the pavement is in its light until the door.
      light: (x, z, out, at) => {
        const street = v.life?.pavement ? this.outside?.is : null;
        (street?.covers(x, z) ? street.street.field : field).at(x, z, out, at);
      },
    };
  }

  /** Where those are who only pass by. */
  private pavement: Place = { x: 0, y: 0, z: 0, light: (x, z, out, at) => this.outside?.is.street.field.at(x, z, out, at) };

  /** Everybody where they belong at once, as on the first day: nobody is still on the way. */
  settle() {
    if (!this.state) return;
    this.lives.clear();
    for (const v of this.storeys) this.inhabit(v, this.state);
    this.sync(this.state);
  }

  /** The restaurant's name goes on the biggest room of the storey in view. */
  private letters() {
    const name = this.state?.name?.trim() ?? '';
    const main = this.storeys
      .filter((v) => v.mode === 'open')
      .flatMap((v) => v.rooms.filter((r) => r.model.name).map((r) => ({ v, r })))
      .sort((a, b) => b.r.model.width * b.r.model.depth - a.r.model.width * a.r.model.depth)[0];
    for (const v of this.storeys) {
      const text = main?.v === v ? name : '';
      if (v.name === text && v.letters) continue;
      if (v.letters) v.storey.group.remove(v.letters);
      v.letters = null;
      v.name = text;
      if (!text || !main) continue;
      const { at: [x, y, z], along, width, wall } = main.r.model.name!;
      const { placed } = main.r.shown;
      const picture = drawName(text, 'day');
      const height = Math.min(this.state?.nameHeight ?? NAME_HEIGHT, (width * picture.height) / picture.width);
      v.letters = lettering(picture, drawName(text, 'lit'), [placed.x + x, y + height / 2, placed.y + z], [along[0], 0, along[1]], height, this.wallNumber(v, main.r) + wall, v.storey.material.uniforms.uOpen);
      v.storey.group.add(v.letters);
    }
  }
  /** Walls of a storey are numbered room by room. */
  private wallNumber(v: StoreyView, r: RoomView) {
    let n = 0;
    for (const q of v.rooms) {
      if (q === r) return n;
      if (q.inside) n += q.model.walls.length - 1 + q.model.pieces.length;
    }
    return n;
  }

  private glow() {
    const steam: [number, number, number][] = [];
    const lamps: [number, number, number, number][] = [];
    for (const v of this.storeys) {
      for (const r of v.rooms) {
        if (!r.inside) continue;
        const { x, y } = r.shown.placed;
        const first = this.wallNumber(v, r);
        const put = ([a, b, c]: readonly number[]): [number, number, number] => [x + a, v.y + b, y + c];
        if (v.mode === 'open' && this.state?.alive) steam.push(...r.model.steam.map(put));
        if (v.mode !== 'open') continue;
        for (const l of r.model.lamps) {
          if (l.evening <= 0.3 || l.to || l.unseen || (l.wall && v.want[first + (l.wall % PIECE)] === 0)) continue;
          for (const at of l.bulbs ?? [l.at]) lamps.push([...put(at), l.bulbs ? 0.27 : 0.62]);
        }
      }
    }
    const street = this.outside?.is;
    if (street?.lively) for (const l of street.plan.lamps) if (!l.unseen) lamps.push([...l.at, HALO * street.lively]);
    this.glows.set(steam, lamps);
  }

  // ---- tables -------------------------------------------------------------

  private sync(s: VenueState) {
    const live = new Map(s.placed.flatMap((p) => p.zone.tables.map((t) => [t.id, t] as const)));
    for (const v of this.storeys) {
      for (const r of v.rooms) {
        r.tables = r.model.tables.map((m) => ({ ...m, table: live.get(m.table.id) ?? m.table }));
      }
      if (v.life) {
        v.life.staffed = !s.built || s.built.has(STAFF);
        v.life.sync(v.rooms.filter((r) => r.inside).flatMap((r) => r.tables.map((t) => t.table)), s.alerts);
        if (!s.alive) v.life.update(0.5);
      }
      this.lay(v);
    }
  }

  /** What stands on the tables: food once somebody has brought it. */
  private lay(v: StoreyView) {
    const { built } = this.state!;
    const laid = v.rooms.filter((r) => r.inside).map((r) => ({
      x: r.shown.placed.x, z: r.shown.placed.y,
      tables: r.tables.filter((t) => !built || built.has(t.table.id)),
    }));
    const waits = (id: string) => !!v.life?.awaits(id);
    const key = waresKey(laid, waits);
    if (key === v.ware) return;
    v.ware = key;
    v.wares.lay(laid, waits);
    v.wares.shine(v.storey.field);
  }

  /** What is written next to the number: what it wants, what is open, or when guests are expected. */
  private words({ status, openAmount, upcomingReservation }: FloorPlanTable, call?: AlertKind): string {
    const s = this.state!;
    const amount = status === TableStatus.OCCUPIED && openAmount && s.money ? s.money(openAmount) : '';
    if (call) return [s.callText?.[call], call === 'bill' ? amount : ''].filter(Boolean).join(' · ');
    return amount || (status === TableStatus.RESERVED ? upcomingReservation?.startTime.slice(0, 5) ?? '' : '');
  }

  /** The words over the tables, and light around those that matter just now. */
  private mark() {
    const s = this.state;
    if (!s) return;
    const rings: Ring[] = [];
    const list: Written[] = [];
    const signs: Written[] = [];
    for (const v of this.storeys) {
      for (const r of v.rooms) {
        if (!r.inside) continue;
        const { x, y: z, width, depth } = r.shown.placed;
        const room: Ring['room'] = [x, z, x + width, z + depth];
        for (const m of r.tables) {
          const { table: t } = m;
          if (s.built && !s.built.has(t.id)) continue;
          const selected = !!s.selectedIds?.has(t.id);
          const call = s.alerts?.get(t.id);
          if (selected || call || this.hovered === t.id) {
            const w = m.width / 2 + REACH;
            const d = m.depth / 2 + REACH;
            const corner = m.round ? Math.min(w, d) : 0.34;
            rings.push({
              at: [x + m.x, v.y, z + m.z], angle: m.angle, width: m.round ? corner : w, depth: m.round ? corner : d, corner,
              tint: !selected && call ? CALL_COLOR[call] : SELECTED,
              strong: selected ? 0.9 : call ? 0.7 : 0.3,
              calls: !!call,
              room,
            });
          }
          if (v.mode === 'closed' || s.mute) continue;
          const { number, status } = t;
          const text = this.words(t, call);
          const chip: Chip = { number, status, call, selected };
          const put = (kind: Written['kind'], up: number, seen: Pick<Written, 'key' | 'draw' | 'frame' | 'pixels' | 'most'>) =>
            list.push({ ...seen, table: t.id, at: [x + m.x, v.y + up, z + m.z], kind, calls: !!call, least: 0.22 });
          const large = (c: Chip) => ({ key: JSON.stringify(c), draw: () => drawChip(c), frame: CHIP, pixels: 30, most: 1.4 });
          // Over the heads of those who sit there, or right over the empty table.
          const over = status === TableStatus.OCCUPIED ? 1.74 : 0.94;
          put('words', over, large({ ...chip, text }));
          // From far away all at one height: then they stand as orderly as the tables do. Who calls stays large.
          put('short', 1.05, call ? large(chip) : { key: `pin${JSON.stringify(chip)}`, draw: () => drawPin(chip), frame: PIN, pixels: 25, most: 3 });
        }
        if (v.mode !== 'open') continue;
        for (const { text, at: [a, b, c] } of r.model.signs) {
          signs.push({ key: `s${text}`, draw: () => drawSign(text), at: [x + a, v.y + b, z + c], kind: 'always', pixels: 21, least: 0.24, most: 0.62 });
        }
      }
    }
    // What is nearer covers what is further away.
    const near = (l: Written) => l.at[0] * this.dir.x + l.at[1] * this.dir.y + l.at[2] * this.dir.z;
    list.sort((a, b) => near(a) - near(b));
    this.rings.set(this.captioned ? rings : []);
    this.written = [...signs, ...list];
    this.labels.set(this.written, this.stacked);
  }

  /** Keeps the labels apart as `camera` sees them, and out from under `covers`; true while they are still moving. */
  spread(camera: THREE.Camera, dt: number, covers: Cover[]): boolean {
    return this.labels.spread(camera, dt, covers);
  }

  /** The table whose label is at this point, in pixels from the middle of the view. */
  labelAt(x: number, y: number): FloorPlanTable | null {
    // Some of them hang behind the storey above.
    const id = this.stacked ? null : this.labels.tableAt(x, y);
    return (id && this.storeys.flatMap((v) => v.rooms.flatMap((r) => r.tables)).find((t) => t.table.id === id)?.table) || null;
  }

  /** The table under a ray, if any. */
  tableAt(ray: THREE.Ray): FloorPlanTable | null {
    let best: FloorPlanTable | null = null;
    let least = Infinity;
    const own = new THREE.Ray();
    const box = new THREE.Box3();
    const hit = new THREE.Vector3();
    const turn = new THREE.Matrix4();
    for (const v of this.storeys) {
      if (v.mode === 'closed') continue;
      for (const r of v.rooms) {
        for (const m of r.tables) {
          turn.makeRotationY(-m.angle).setPosition(r.shown.placed.x + m.x, v.y, r.shown.placed.y + m.z).invert();
          own.copy(ray).applyMatrix4(turn);
          const [w, d] = [m.width / 2 + REACH, m.depth / 2 + REACH];
          box.min.set(-w, 0, -d);
          box.max.set(w, 1.4, d);
          if (!own.intersectBox(box, hit)) continue;
          const far = hit.distanceTo(own.origin);
          if (far >= least) continue;
          least = far;
          best = m.table;
        }
      }
    }
    return best;
  }

  /** True when that changes the picture. */
  hover(id: string | null): boolean {
    if (id === this.hovered) return false;
    this.hovered = id;
    return (this.stale = true);
  }

  /** What is written and marked over the venue, 0: nothing yet … 1. */
  set captions(k: number) {
    if (!k !== !this.captioned) this.stale = true;
    this.captioned = k;
    this.labels.shown = k;
  }

  /** A plainer light on weak devices. */
  simplify(plain: boolean) {
    this.plain = plain;
  }

  // ---- walls and light ----------------------------------------------------

  /** Walls between the viewer and a room sink, and rise again. True while one of them moves. */
  private fold(dt: number): boolean {
    const flat = Math.hypot(this.dir.x, this.dir.z) || 1;
    const built = this.state?.built;
    let moving = false;
    let turned = false;
    for (const v of this.storeys) {
      const { storey } = v;
      const { uOpen } = storey.material.uniforms;
      storey.walls.forEach((w, i) => {
        if (!w) return;
        const toward = (w.outward[0] * this.dir.x + w.outward[1] * this.dir.z) / flat;
        // Once down, a wall waits a little before it comes up again: no flapping.
        const was = v.want[i] ?? 1;
        const want = v.mode === 'closed' ? 1 : v.mode === 'stacked' || w.shared ? 0 : toward >= (was ? 0.14 : 0.08) ? 0 : 1;
        turned ||= v.want[i] !== want;
        v.want[i] = want;
        const rest = want - storey.open[i];
        storey.open[i] = Math.abs(rest) < 0.006 ? want : storey.open[i] + rest * (1 - Math.exp(-8 * dt));
        if (storey.open[i] !== want) moving = true;
        uOpen.value[i] = storey.open[i];
      });
      storey.pieces.forEach((id, i) => {
        const want = !built || built.has(id!) ? 1 : 0;
        turned ||= v.want[i] !== want;
        v.want[i] = want;
        // A little too tall at first, then it settles.
        const rest = want - storey.open[i];
        const speed = (v.speed[i] ?? 0) + (rest * 150 - (v.speed[i] ?? 0) * 14) * Math.min(dt, 0.04);
        const there = dt > 1 || (Math.abs(rest) < 0.004 && Math.abs(speed) < 0.05);
        v.speed[i] = there ? 0 : speed;
        storey.open[i] = uOpen.value[i] = there ? want : Math.max(0, storey.open[i] + speed * dt);
        if (!there) moving = true;
      });
      v.want[0] = 1;
    }
    if (turned) this.glow();
    return moving;
  }

  private cancel() {
    const { bake } = this;
    this.bake = null;
    this.maker.drop();
    bake?.drop();
  }

  /** Works out light that has been ordered from outside, before anything else. */
  favour({ job, care, holds, done }: LightOrder) {
    if (!this.surfaces) return;
    this.cancel();
    this.maker.begin(job(this.surfaces), care);
    this.bake = { holds, done, drop: () => undefined };
  }

  /** Work for something that is about to go. */
  private forget(model: LitModel) {
    this.waiting = this.waiting.filter((w) => w.model !== model);
  }

  /** Light for all of `model`, which stands at `y`; `others` only throw shade on it. */
  private job(model: LitModel, set: LightSet, surfaces: THREE.Texture, y: number, open: number[], lamps: Lamp[], others: StoreyView[]): LightJob {
    const matrix = new THREE.Matrix4().makeTranslation(0, y, 0);
    const bounds = model.bounds.clone().translate(new THREE.Vector3(0, y, 0));
    const shades = others.flatMap(({ storey, to, want }): Shade[] => {
      bounds.union(storey.bounds.clone().translate(new THREE.Vector3(0, to, 0)));
      return [storey.geometry, storey.flats].map((geometry) => ({ geometry, matrix: new THREE.Matrix4().makeTranslation(0, to, 0), open: want }));
    });
    const { geometry, sheets } = model;
    return {
      bodies: [{ geometry, matrix, light: set.body, open }],
      flats: [{ geometry: sheets.geometry, spots: sheets.spots, matrix, light: set.flats, open }],
      shades, bounds, surfaces, lamps,
    };
  }

  /** The lamps of a storey where it stands. */
  private lampsOf(v: StoreyView): Lamp[] {
    const up = ([x, y, z]: readonly number[]): [number, number, number] => [x, y + v.to, z];
    return v.storey.lamps.map((l) => ({ ...l, at: up(l.at), to: l.to && up(l.to) }));
  }

  /** What the light of a storey depends on. */
  private litBy(v: StoreyView) {
    const above = this.stacked ? '' : this.storeys.filter((w) => w.level > v.level).map((w) => `${w.key}${w.want.join('')}`).join();
    return `${v.want.join('')}|${above.length}${above.slice(-200)}|${v.to.toFixed(2)}`;
  }

  /** Works on the light if there is `time` for it, or to its end. True while there is something left to do. */
  private shine(time: boolean | 'all'): boolean {
    this.waiting = this.waiting.filter(({ look, model }) => {
      const values = look(time === 'all');
      if (!values) return true;
      model.field.fill([values[0].slice(), values[1].slice()]);
      for (const v of this.storeys) if (v.storey === model) v.wares.shine(model.field);
      return false;
    });
    const { bake } = this;
    if (bake) {
      if (!bake.holds()) this.cancel();
      else if (time === 'all' ? this.maker.step(Infinity) : time && this.maker.advance()) this.finish();
      return true;
    }
    if (!this.surfaces) return this.waiting.length > 0;
    // First something for every storey, then the good light, and the street last of all.
    const next = this.storeys.find((v) => !v.storey.light) ?? this.storeys.find((v) => v.storey.lit !== `${this.litBy(v)}!`);
    if (next) this.begin(next, this.surfaces);
    else if (!this.pave(this.surfaces)) return this.waiting.length > 0;
    return true;
  }
  private care = (fine: boolean): LightCare => (!fine ? ROUGH : this.plain ? PLAIN : FINE);

  private begin(v: StoreyView, surfaces: THREE.Texture) {
    const { storey } = v;
    const fine = this.unseen || !!storey.light;
    const key = this.litBy(v);
    const above = this.stacked ? [] : this.storeys.filter((w) => w.level > v.level);
    this.work(storey, fine ? `${key}!` : key, () => this.storeys.some((w) => w.storey === storey) && this.litBy(v) === key,
      (set) => this.maker.begin(this.job(storey, set, surfaces, v.to, v.want, this.lampsOf(v), above), this.care(fine)));
    if (fine) return;
    this.maker.step(Infinity);
    this.finish();
  }

  /** Begins to work out a new light for `model`. */
  private work(model: LitModel, lit: string, holds: () => boolean, begin: (set: LightSet) => void) {
    const set = model.blank(!this.plain);
    begin(set);
    this.bake = {
      holds,
      done: () => {
        model.shine(set);
        model.lit = lit;
        this.forget(model);
        this.waiting.push({ look: this.maker.read(set.body, model.spots, model.field.spots.length), model });
      },
      drop: () => [set.body, set.flats].forEach((t) => t.dispose()),
    };
  }

  private finish() {
    const { bake } = this;
    this.bake = null;
    bake?.done();
  }

  /** What there is to do next for the street: build it, light the vehicles, light all of it. False when there is nothing. */
  private pave(surfaces: THREE.Texture): boolean {
    const { site, builder, building, outside } = this;
    if (!site || !builder) return false;
    if (!outside) {
      if (building?.key !== site.key) this.building = { key: site.key, steps: builder(site.is) };
      const { done, value } = this.building!.steps.next();
      if (done && value) {
        this.building = null;
        this.outside = { key: site.key, is: value };
        value.group.visible = false;
        this.root.add(value.group);
      }
      return true;
    }
    const { is } = outside;
    const holds = () => this.outside === outside;
    if (!is.fleet.ready) {
      this.maker.begin(is.fleet.job(surfaces), this.care(true));
      this.bake = { holds, done: () => (is.fleet.ready = true), drop: () => undefined };
      return true;
    }
    // The storeys above the first one throw shade as well, unless they hang apart.
    const near = this.stacked ? this.storeys.slice(0, 1) : this.storeys;
    const by = () => near.map((v) => `${v.storey.geometry.id}:${this.litBy(v)}`).join();
    const key = by();
    if (is.street.lit === key) return false;
    // In the evening the rooms shine out onto the pavement: the lamps close to their edge do.
    const { foot } = site.is;
    const far = ({ at: [x, , z] }: Lamp) => Math.min(x - foot.x0, foot.x1 - x, z - foot.z0, foot.z1 - z);
    const lamps = near.filter((v) => v.level === 0 && v.mode !== 'closed').flatMap((v) => this.lampsOf(v)).sort((a, b) => far(a) - far(b));
    this.work(is.street, key, () => holds() && by() === key,
      (set) => this.maker.begin(this.job(is.street, set, surfaces, 0, [], [...is.plan.lamps, ...lamps].slice(0, LAMPS), near), this.care(true)));
    return true;
  }

  /** Everything finished before the picture is looked at: for stills and tests. */
  complete() {
    this.fold(1e3);
    this.unseen = true;
    for (let i = 0; i < 1e4 && this.shine('all'); i++);
    this.unseen = false;
    for (const m of [...this.storeys.map((v) => v.storey), ...(this.outside ? [this.outside.is.street] : [])]) m.fade(1);
    this.stroll(1e3);
  }

  // ---- street -------------------------------------------------------------

  /** Lets a street run past the storey on the ground, built by `builder`; `null` takes it away. */
  outdoors(builder: StreetBuilder | null) {
    this.builder = builder;
  }
  /** The street, as soon as it is built. */
  get street(): Outside | null {
    return this.outside?.is ?? null;
  }
  /** Directions of light the graphics chip gets done in a sixtieth of a second, 0 until that is known. */
  get speed() {
    return this.maker.speed;
  }

  /** The street comes and goes. True while it does. */
  private stroll(dt: number): boolean {
    const { site, builder, outside } = this;
    let moving = false;
    if (outside) {
      const { is } = outside;
      const fits = site?.key === outside.key;
      is.wanted = fits && !!builder && !!is.street.light;
      moving = is.step(dt, !!this.state?.alive);
      if (moving) this.glow();
      // Without a view for it, it waits; without strength for it, or with another building, it has to go.
      if ((is.gone && !builder) || (site && !fits)) {
        this.forget(is.street);
        if (this.bake && !this.bake.holds()) this.cancel();
        is.dispose();
        this.outside = null;
      }
    }
    if (!builder) this.building = null;
    const laid = this.outside?.is.laid ?? 0;
    this.storeys.forEach(({ storey, level, life }, i) => {
      if (!i) storey.stands = 1 - laid;
      if (life) life.pavement = level === 0 && laid === 1;
    });
    return moving;
  }

  // ---- time ---------------------------------------------------------------

  /**
   * One step in time; `dir` points from the venue to the viewer, `time`: the
   * light may be worked on as well. True while something is still under way
   * that has to be drawn, whether people move or not.
   */
  step(dt: number, dir: THREE.Vector3, evening: number, time: boolean): boolean {
    const s = this.state;
    if (!s) return this.shine(time);
    this.dir.copy(dir).normalize();
    const sector = Math.round(Math.atan2(dir.x, dir.z) / 0.5);
    if (sector !== this.sector) {
      this.sector = sector;
      this.stale = true;
    }
    let busy = this.fold(dt);
    for (const v of this.storeys) {
      const rest = v.to - v.y;
      if (rest) {
        v.y = Math.abs(rest) < 0.004 ? v.to : v.y + rest * (1 - Math.exp(-5.5 * dt));
        v.storey.group.position.y = v.y;
        v.place.y = v.y;
        this.glow();
        this.stale = busy = true;
      }
      if (v.storey.fade(dt * 2.2)) busy = true;
    }
    if (this.outside?.is.street.fade(dt * 2.2)) busy = true;
    if (this.shine(time)) busy = true;
    if (this.stroll(dt)) busy = true;
    if (this.stale) {
      this.mark();
      this.stale = false;
    }
    if (s.alive) this.time += dt;
    this.evening = evening;
    this.glows.light(evening);
    if (this.crowd) {
      const figures: Figure[] = [];
      const places: Place[] = [];
      for (const { life, place } of this.storeys) {
        if (!life) continue;
        life.viewer = Math.atan2(dir.x, dir.z);
        if (s.alive) life.update(dt);
        for (const f of life.figures) {
          figures.push(f);
          places.push(place);
        }
      }
      for (const f of this.outside?.is.passers ?? []) {
        figures.push(f);
        places.push(this.pavement);
      }
      this.crowd.draw(figures, places);
    }
    return busy;
  }

  /**
   * `pixel`: metres one pixel covers at a distance of one metre; `tall`: how
   * many points of the screen somebody in the middle of it is high.
   */
  look(pixel: number, far: boolean, tall: number) {
    this.labels.look(pixel, far);
    this.near = !this.plain && tall > (this.near ? 190 : 220);
    this.crowd?.look(this.near);
  }

  /** Colours, clock and surfaces are shared by all shaders on the page, so each venue sets its own just before it is drawn. */
  draw(gl: THREE.WebGLRenderer, camera: THREE.Camera) {
    setMood(this.evening);
    mood.uTime.value = this.time;
    mood.uSurfaces.value = this.surfaces;
    this.crowd?.show(camera);
    gl.render(this.root, camera);
  }

  /** Is there a picture worth showing? */
  get lit() {
    return this.storeys.length > 0 && this.storeys.every((v) => v.storey.light);
  }

  dispose() {
    this.cancel();
    this.waiting = [];
    for (const v of this.storeys) {
      if (v.letters) v.storey.group.remove(v.letters);
      v.wares.dispose();
      v.storey.dispose();
    }
    for (const s of this.spare.values()) s.dispose();
    this.outside?.is.dispose();
    this.crowd?.dispose();
    this.surfaces?.dispose();
    if (mood.uSurfaces.value === this.surfaces) mood.uSurfaces.value = null;
    for (const m of [this.rings, this.labels, this.glows]) m.dispose();
    this.maker.dispose();
  }
}
