import { makeOrder, serve, type OrderLine, type Restaurant, type SceneTable, type TableState } from './model';

/**
 * What happens in the little restaurant by itself, second by second: guests
 * come, dishes get ready, bills are asked for, and the staff help out where the
 * visitor only watches. How people move is not its business: the 3D view tells
 * it when they have sat down and when a waiter has brought the food.
 */

export interface ServiceEvents {
  /** Something about the tables has changed. */
  changed: () => void;
  /** An order goes to the kitchen. */
  sent: (t: SceneTable) => void;
  paid: (t: SceneTable) => void;
}

/** Seconds a dish takes; guests want their food while the visitor still looks. */
const COOKING = 3;
/** So long at most until somebody sits, or has been served, whatever the view says. */
const PATIENCE = 26;
/** Between one party and the next. */
const ARRIVALS = 6;

const has = (t: SceneTable, ...states: TableState[]) => states.includes(t.state);

export class Service {
  /** Tables whose food may be carried out. */
  readonly cooked = new Set<number>();
  private running = true;
  private arrivals = 3;

  /** `still`: nobody walks in the picture, so guests sit and food stands there at once. */
  constructor(private life: Restaurant, private random: () => number, private on: ServiceEvents, private still = false) {}

  private move(t: SceneTable, state: TableState) {
    t.state = state;
    t.since = 0;
    this.cooked.delete(t.no);
    this.on.changed();
  }

  /** The guests of a table have sat down. */
  seated(no: number) {
    const t = this.life.tables[no - 1];
    if (t.state === 'coming') this.move(t, 'order');
  }

  served(no: number) {
    const t = this.life.tables[no - 1];
    if (t.state === 'kitchen') this.move(t, 'eating');
  }

  /** One tap on a table that waits for something. */
  act(no: number) {
    const t = this.life.tables[no - 1];
    const what = serve(this.life, no);
    if (!what) return;
    this.cooked.delete(no);
    if (what === 'sent') this.on.sent(t);
    else this.on.paid(t);
    this.on.changed();
  }

  /** Guests at this table order now, whatever they were doing. */
  orderFrom(no: number, lines?: OrderLine[]) {
    const t = this.life.tables[no - 1];
    if (t.state === 'kitchen' || !this.running) return;
    if (lines) t.lines = lines;
    else if (t.state !== 'order') t.lines = makeOrder(this.random, t.seats);
    t.state = 'order';
    this.act(no);
  }

  /** In the evening every seat is taken. */
  fill() {
    if (!this.running) return;
    const free = this.life.tables.filter((t) => t.state === 'empty');
    for (const t of free) Object.assign(t, { state: 'eating', since: this.random() * 8, lines: makeOrder(this.random, t.seats) });
    if (free.length) this.on.changed();
  }

  /** `false` sends everybody home; `true` starts in the middle of a good evening. */
  open(open: boolean) {
    if (open === this.running) return;
    this.running = open;
    this.cooked.clear();
    const usual: TableState[] = ['eating', 'order', 'bill', 'eating'];
    for (const t of this.life.tables) {
      t.state = open ? usual[Math.floor(this.random() * usual.length)] : 'empty';
      t.since = open ? this.random() * 6 : 0;
    }
    this.on.changed();
  }

  step(dt: number) {
    if (!this.running) return;
    const patience = this.still ? 0.5 : PATIENCE;
    for (const t of this.life.tables) {
      t.since += dt;
      if (t.state === 'coming' && t.since > patience) this.move(t, 'order');
      else if (t.state === 'kitchen' && t.since > COOKING + patience) this.move(t, 'eating');
      else if (t.state === 'kitchen' && t.since > COOKING && !this.cooked.has(t.no)) {
        this.cooked.add(t.no);
        this.on.changed();
      } else if (t.state === 'eating' && t.since > 24 + t.no * 2.6) this.move(t, 'bill');
      // Nobody waits forever.
      else if (has(t, 'order', 'bill') && t.since > 15 + t.no * 1.7) this.act(t.no);
    }
    if ((this.arrivals -= dt) > 0) return;
    this.arrivals = ARRIVALS;
    const free = this.life.tables.filter((t) => t.state === 'empty' && t.since > 2);
    if (free.length < 2) return;
    const t = free[Math.floor(this.random() * free.length)];
    t.lines = makeOrder(this.random, t.seats);
    this.move(t, 'coming');
  }
}
