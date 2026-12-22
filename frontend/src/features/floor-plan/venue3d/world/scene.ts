import * as THREE from 'three';
import { FloorElementType, FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../../types';
import type { AlertKind } from '../../venueAlerts';
import type { Arrangement, ShownZone, ZoneMode } from '../arrange';
import { elementCenter, upm, type PlacedZone } from '../building';
import { CALL_COLOR, SELECTED, STATUS_COLOR, drawCall, drawName, drawPill, drawSign, typefaceReady } from '../labels';
import { StoreyLife, type Figure } from '../life';
import { FINE, LightMaker, PLAIN, ROUGH, WALLS, type LightCare, type LightJob } from './light';
import { Glows, Labels, Patches, Rings, lettering, type Ring, type Written } from './marks';
import { mood, setMood } from './material';
import { Crowd, type PeopleShapes, type Place } from './people';
import { buildRoom, styleOf, type RoomModel, type RoomOptions, type TableModel } from './room';
import { Storey, type LightSet, type RoomIn } from './storey';
import { buildIsland, type Island, type Rect } from './street';
import { Fleet, Traffic } from './traffic';
import { Wares, waresKey } from './wares';

/** Everything there is to see of one venue, and what moves in it. */

export interface VenueState {
  /** Every zone where it stands in the building. */
  placed: PlacedZone[];
  arrangement: Arrangement;
  /** The piece of street around the ground floor. */
  street: boolean;
  /** People move about; otherwise only guests who sit still. */
  alive: boolean;
  name?: string;
  selectedIds?: ReadonlySet<string>;
  alerts?: ReadonlyMap<string, AlertKind>;
  /** Words for the bubble of a calling table; an icon alone without them. */
  callText?: Partial<Record<AlertKind, string>>;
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

/** The name on the wall, with the air above and below the letters. */
const NAME_HEIGHT = 0.95;
/** Around a table: what still counts as touching it. */
const REACH = 0.46;
const SPARE = 4;

/** Would white letters get lost on this? */
const bright = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) > 190;
};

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
  private wheels = new Patches(0.5, 0.62, 1);
  private under = new Patches(3.4, 0.42, 0);
  private crowd: Crowd | null = null;
  private surfaces: THREE.DataArrayTexture | null = null;
  private fleet: Fleet | null = null;
  private traffic: { island: Island; traffic: Traffic; place: Place } | null = null;
  private maker: LightMaker;
  private bake: { what: StoreyView | Fleet; set: LightSet | null; key: string; fine: boolean } | null = null;
  private waiting: { look: () => Float32Array | null; storey: Storey }[] = [];
  private hovered: string | null = null;
  private written: Written[] = [];
  private stale = true;
  /** Middle of what is on show, for shade under the model. */
  private dir = new THREE.Vector3(0.434, 0.574, 0.695);
  private sector = 0;
  private born = true;
  /** People are big enough on the screen for their good clothes. */
  private near = false;
  /** Seconds since the start: its own, whatever other venues are on the page. */
  private time = 0;
  private evening = 0;

  /** `plain`: for weak devices. */
  constructor(gl: THREE.WebGLRenderer, private plain: boolean) {
    this.maker = new LightMaker(gl, plain ? 1024 : 1536);
    this.root.matrixWorldAutoUpdate = true;
    this.root.add(this.under.mesh, this.rings.mesh, this.wheels.mesh, this.glows.mesh, this.labels.mesh);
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
    if (before?.placed !== next.placed || before.arrangement !== next.arrangement || before.street !== next.street || before.alive !== next.alive) this.build(next);
    this.sync(next);
    if (before?.name !== next.name) this.letters();
    this.stale = true;
  }

  // ---- plan ---------------------------------------------------------------

  private build(s: VenueState) {
    const { shown } = s.arrangement;
    const levels = [...new Set(shown.map((z) => z.placed.zone.level))].sort((a, b) => a - b);
    const top = Math.max(...s.placed.map((p) => p.zone.level));
    const used = new Set<string>();
    const old = new Map(this.storeys.map((v) => [v.level, v]));
    const views = levels.map((level): StoreyView => {
      const here = shown.filter((z) => z.placed.zone.level === level);
      const island = s.street && level === 0;
      const hasAbove = top > level;
      const shapes = here.map((z) => shapeOf(z.placed.zone));
      const walls = Math.floor((WALLS - 1) / here.length);
      const rooms = here.map((z, i): RoomIn => ({ placed: z.placed, mode: z.mode, room: this.room(z.placed.zone, `${shapes[i]}${hasAbove}${walls}${!!s.built}`, { hasAbove, walls, pieces: !!s.built }) }));
      const key = JSON.stringify([here.map((z, i) => [shapes[i], z.placed.x, z.placed.y, z.mode === 'closed', hasAbove]), island, walls, !!s.built]);
      const { mode, y } = here[0];
      const was = old.get(level);
      let storey: Storey;
      if (was?.key === key) storey = was.storey;
      else {
        const kept = this.spare.get(key);
        this.spare.delete(key);
        storey = kept ?? new Storey(rooms, island ? this.island(here) : null);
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
      if (this.bake?.what !== undefined && !(this.bake.what instanceof Fleet) && this.bake.what.storey === spare) this.cancel();
      this.waiting = this.waiting.filter((w) => w.storey !== spare);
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
    this.people(s);
    this.underneath();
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
  private inhabit(v: StoreyView, { alive, street }: Pick<VenueState, 'alive' | 'street'>) {
    const rooms = v.rooms.filter((r) => r.inside);
    if (!rooms.length) {
      this.lives.delete(v.level);
      return;
    }
    const x0 = Math.min(...rooms.map((r) => r.shown.placed.x));
    const z0 = Math.min(...rooms.map((r) => r.shown.placed.y));
    const ground = street && v.level === 0;
    const key = `${alive}${ground}${v.key}`;
    const kept = this.lives.get(v.level);
    v.life = kept?.key === key ? kept.life : new StoreyLife(rooms.map(({ zone, model, shown: { placed: p } }) => {
      const [x, z] = [p.x - x0, p.y - z0];
      return { zone, x, z, tables: model.tables.map((t) => ({ id: t.table.id, x: x + t.x, z: z + t.z, seats: t.seats.map((q) => ({ ...q, x: x + q.x, z: z + q.z })) })) };
    }), !alive, ground);
    v.life.tell = (what, table) => {
      if (what === 'served') this.lay(v);
      this.state?.onNews?.(what, table);
    };
    this.lives.set(v.level, { key, life: v.life });
    const { field } = v.storey;
    v.place = { x: x0, y: v.y, z: z0, light: (x, z, out, at) => field.at(x, z, out, at) };
  }

  /** Everybody where they belong at once, as on the first day: nobody is still on the way. */
  settle() {
    if (!this.state) return;
    this.lives.clear();
    for (const v of this.storeys) this.inhabit(v, this.state);
    this.sync(this.state);
  }

  /** The street around the ground floor, with a way in at every door to it. */
  private island(here: ShownZone[]): Island {
    const foot: Rect = {
      x0: Math.min(...here.map((z) => z.placed.x)), z0: Math.min(...here.map((z) => z.placed.y)),
      x1: Math.max(...here.map((z) => z.placed.x + z.placed.width)), z1: Math.max(...here.map((z) => z.placed.y + z.placed.depth)),
    };
    const doors = here.flatMap(({ placed: p }) => p.zone.elements.filter((e) => e.type === FloorElementType.DOOR).flatMap((e) => {
      const c = elementCenter(e);
      const k = upm(p.zone);
      const [x, z] = [p.x + c.x / k, p.y + c.y / k];
      return foot.z1 - z < 0.8 ? [x] : [];
    }));
    const main = [...here].sort((a, b) => b.placed.width * b.placed.depth - a.placed.width * a.placed.depth)[0];
    return buildIsland(foot, doors, styleOf(main.placed.zone));
  }

  private people(s: VenueState) {
    const ground = this.storeys.find((v) => v.level === 0);
    const island = ground?.storey.island ?? null;
    if (this.traffic && (this.traffic.island !== island || !s.alive || this.plain)) {
      this.root.remove(this.traffic.traffic.group);
      this.traffic.traffic.dispose();
      this.traffic = null;
    }
    if (!island || !ground || !s.alive || this.plain || this.traffic) return;
    this.fleet ??= new Fleet();
    const traffic = new Traffic(island, this.fleet, this.wheels);
    const { field } = ground.storey;
    this.traffic = { island, traffic, place: { x: 0, y: ground.y, z: 0, light: (x, z, out, at) => field.at(x, z, out, at) } };
    this.root.add(traffic.group);
  }

  /** Soft shade of the whole model on the table it stands on. */
  private underneath() {
    const low = this.storeys[0];
    if (!low) return this.under.set([]);
    const { min, max } = low.storey.bounds;
    const y = low.to + min.y - 0.02;
    this.under.set([{ at: [(min.x + max.x) / 2 - 0.5, y, (min.z + max.z) / 2 + 0.1], width: (max.x - min.x) / 2 - 0.2, depth: (max.z - min.z) / 2 - 0.2, strong: 1 }]);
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
      const picture = drawName(text, bright(styleOf(main.r.zone).accent.tint) ? 'dark' : 'pale');
      const height = Math.min(NAME_HEIGHT, (width * picture.height) / picture.width);
      v.letters = lettering(picture, drawName(text, 'lit'), [placed.x + x, y, placed.y + z], [along[0], 0, along[1]], height, this.wallNumber(v, main.r) + wall, v.storey.material.uniforms.uOpen);
      v.storey.group.add(v.letters);
    }
  }
  /** Walls of a storey are numbered room by room. */
  private wallNumber(v: StoreyView, r: RoomView) {
    let n = 0;
    for (const q of v.rooms) {
      if (q === r) return n;
      if (q.inside) n += q.model.walls.length - 1;
    }
    return n;
  }

  private glow() {
    const steam: [number, number, number][] = [];
    const lamps: [number, number, number][] = [];
    for (const v of this.storeys) {
      for (const r of v.rooms) {
        if (!r.inside) continue;
        const { x, y } = r.shown.placed;
        const put = ([a, b, c]: readonly number[]): [number, number, number] => [x + a, v.y + b, y + c];
        if (v.mode === 'open' && this.state?.alive) steam.push(...r.model.steam.map(put));
        if (v.mode === 'open') lamps.push(...r.model.lamps.map(put));
      }
      const { island } = v.storey;
      if (island) lamps.push(...island.lamps.map(([a, b, c]): [number, number, number] => [a, v.y + b, c]));
    }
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

  /** Lights around the tables and the words over them. */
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
          if (s.mute && !selected && !call && this.hovered !== t.id) continue;
          const w = m.width / 2 + REACH;
          const d = m.depth / 2 + REACH;
          const corner = m.round ? Math.min(w, d) : 0.34;
          rings.push({
            at: [x + m.x, v.y, z + m.z], angle: m.angle, width: m.round ? corner : w, depth: m.round ? corner : d, corner,
            tint: selected ? SELECTED : call ? CALL_COLOR[call] : STATUS_COLOR[t.status] ?? STATUS_COLOR[TableStatus.AVAILABLE],
            strong: selected || call ? 1 : this.hovered === t.id ? 0.85 : t.status === TableStatus.OCCUPIED ? 0.45 : t.status === TableStatus.RESERVED ? 0.38 : 0.06,
            calls: !!call,
            room,
          });
          if (v.mode === 'closed' || s.mute) continue;
          const at: [number, number, number] = [x + m.x, v.y + 1.16, z + m.z];
          const { number, status, activeOrderCount } = t;
          list.push({ key: `t${number}|${status}|${activeOrderCount}|${selected}`, draw: () => drawPill({ number, status, activeOrderCount }, selected), at, kind: 'foot', pixels: 38, least: 0.5, most: 1.6 });
          if (!call) continue;
          const text = s.callText?.[call];
          list.push({ key: `c${call}|${text}`, draw: () => drawCall(call, text), at, kind: 'call', pixels: 46, least: 0.62, most: 1.9 });
          list.push({ key: `c${call}`, draw: () => drawCall(call), at, kind: 'sign', pixels: 46, least: 0.62, most: 1.9 });
        }
        if (v.mode !== 'open') continue;
        for (const { text, at: [a, b, c] } of r.model.signs) {
          signs.push({ key: `s${text}`, draw: () => drawSign(text), at: [x + a, v.y + b, z + c], kind: 'foot', pixels: 21, least: 0.24, most: 0.62 });
        }
      }
    }
    // What is nearer covers what is further away.
    const near = (l: Written) => l.at[0] * this.dir.x + l.at[1] * this.dir.y + l.at[2] * this.dir.z;
    list.sort((a, b) => near(a) - near(b));
    this.rings.set(rings);
    this.written = [...signs, ...list];
    this.labels.set(this.written, this.stacked);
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

  /** Leaves away what only makes company, or brings it back. */
  simplify(plain: boolean) {
    if (plain === this.plain) return;
    this.plain = plain;
    if (this.state) this.people(this.state);
  }

  // ---- walls and light ----------------------------------------------------

  /** Walls between the viewer and a room sink, and rise again. True while one of them moves. */
  private fold(dt: number): boolean {
    const flat = Math.hypot(this.dir.x, this.dir.z) || 1;
    const built = this.state?.built;
    let moving = false;
    for (const v of this.storeys) {
      const { storey } = v;
      const { uOpen } = storey.material.uniforms;
      storey.walls.forEach((w, i) => {
        if (!w) return;
        const toward = (w.outward[0] * this.dir.x + w.outward[1] * this.dir.z) / flat;
        // Once down, a wall waits a little before it comes up again: no flapping.
        const was = v.want[i] ?? 1;
        const want = v.mode === 'closed' ? 1 : v.mode === 'stacked' || w.shared ? 0 : toward >= (was ? 0.14 : 0.08) ? 0 : 1;
        v.want[i] = want;
        const rest = want - storey.open[i];
        storey.open[i] = Math.abs(rest) < 0.006 ? want : storey.open[i] + rest * (1 - Math.exp(-8 * dt));
        if (storey.open[i] !== want) moving = true;
        uOpen.value[i] = storey.open[i];
      });
      storey.pieces.forEach((id, i) => {
        const want = !built || built.has(id!) ? 1 : 0;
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
    return moving;
  }

  private cancel() {
    const { bake } = this;
    this.bake = null;
    this.maker.drop();
    if (!bake?.set) return;
    bake.set.body.dispose();
    bake.set.grounds.forEach((g) => g.dispose());
  }

  private job(v: StoreyView, set: LightSet): LightJob {
    const at = (w: StoreyView) => new THREE.Matrix4().makeTranslation(0, w.to, 0);
    const above = this.stacked ? [] : this.storeys.filter((w) => w.level > v.level);
    const grounds = v.storey.groundsFor(set, v.to);
    const bounds = v.storey.bounds.clone().translate(new THREE.Vector3(0, v.to, 0));
    for (const w of above) bounds.union(w.storey.bounds.clone().translate(new THREE.Vector3(0, w.to, 0)));
    return {
      bodies: [{ geometry: v.storey.geometry, matrix: at(v), light: set.body, open: v.want, floor: grounds[0] }],
      shades: above.map((w) => ({ geometry: w.storey.geometry, matrix: at(w), open: w.want })),
      grounds, bounds,
      lamps: v.storey.lamps.map(([x, y, z, p]) => [x, y + v.to, z, p]),
    };
  }

  /** What the light of a storey depends on. */
  private litBy(v: StoreyView) {
    const above = this.stacked ? '' : this.storeys.filter((w) => w.level > v.level).map((w) => `${w.key}${w.want.join('')}`).join();
    return `${v.want.join('')}|${above.length}${above.slice(-200)}|${v.to.toFixed(2)}`;
  }

  /** Works on the light; `looks` directions at most. True while there is something left to do. */
  private shine(looks: number): boolean {
    this.waiting = this.waiting.filter(({ look, storey }) => {
      const values = look();
      if (!values) return true;
      storey.field.fill(values.slice());
      for (const v of this.storeys) if (v.storey === storey) v.wares.shine(storey.field);
      return false;
    });
    const { bake } = this;
    if (bake) {
      const v = bake.what;
      if (!(v instanceof Fleet) && (!this.storeys.includes(v) && !this.storeys.some((w) => w.storey === v.storey) || this.litBy(v) !== bake.key)) this.cancel();
      else {
        if (this.maker.step(looks)) this.finish();
        return true;
      }
    }
    // First something for every storey, then the good light, then the vehicles.
    const next = this.storeys.find((v) => !v.storey.light) ?? this.storeys.find((v) => v.storey.lit !== `${this.litBy(v)}!`);
    if (next) {
      const fine = !!next.storey.light;
      const set = next.storey.blank(!this.plain);
      this.bake = { what: next, set, key: this.litBy(next), fine };
      this.maker.begin(this.job(next, set), this.care(fine));
      if (!fine) {
        this.maker.step(Infinity);
        this.finish();
      }
      return true;
    }
    if (this.fleet && !this.fleet.ready) {
      this.bake = { what: this.fleet, set: null, key: '', fine: true };
      this.maker.begin(this.fleet.job(), this.fleet.care);
      return true;
    }
    return this.waiting.length > 0;
  }
  private care = (fine: boolean): LightCare => (!fine ? ROUGH : this.plain ? PLAIN : FINE);

  private finish() {
    const { bake } = this;
    if (!bake) return;
    this.bake = null;
    if (bake.what instanceof Fleet) {
      bake.what.ready = true;
      return;
    }
    const { storey } = bake.what;
    storey.shine(bake.set!);
    storey.lit = bake.fine ? `${bake.key}!` : bake.key;
    this.waiting = this.waiting.filter((w) => w.storey !== storey);
    this.waiting.push({ look: this.maker.read(bake.set!.body, storey.spots, storey.field.spots.length), storey });
  }

  /** Everything finished before the picture is looked at: for stills and tests. */
  complete() {
    this.fold(1e3);
    for (let i = 0; i < 1e4 && this.shine(16); i++);
    for (const v of this.storeys) v.storey.fade(1);
  }

  // ---- time ---------------------------------------------------------------

  /**
   * One step in time; `dir` points from the venue to the viewer. True while
   * something is still under way that has to be drawn, whether people move or not.
   */
  step(dt: number, dir: THREE.Vector3, evening: number, looks: number): boolean {
    const s = this.state;
    if (!s) return false;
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
        if (this.traffic && v.level === 0) this.traffic.place.y = v.y;
        this.glow();
        this.stale = busy = true;
      }
      if (v.storey.fade(dt * 2.2)) busy = true;
    }
    if (this.shine(looks)) busy = true;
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
        if (s.alive) life.update(dt);
        for (const f of life.figures) {
          figures.push(f);
          places.push(place);
        }
      }
      if (this.traffic) {
        this.traffic.traffic.update(dt);
        for (const f of this.traffic.traffic.figures) {
          figures.push(f);
          places.push(this.traffic.place);
        }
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
    gl.render(this.root, camera);
  }

  /** Is there a picture worth showing? */
  get lit() {
    return this.storeys.every((v) => v.storey.light);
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
    this.traffic?.traffic.dispose();
    this.fleet?.dispose();
    this.crowd?.dispose();
    this.surfaces?.dispose();
    if (mood.uSurfaces.value === this.surfaces) mood.uSurfaces.value = null;
    for (const m of [this.rings, this.labels, this.glows, this.wheels, this.under]) m.dispose();
    this.maker.dispose();
  }
}
