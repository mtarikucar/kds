import { TableStatus, type Table } from "../../types";

/** What waits at a table: guest orders to approve, calls, bill requests. */
export interface TableSignals {
  orders: number;
  waiter: number;
  bill: number;
}

/** How a table looks on the board. One colour means one thing. */
export type TableTone = "approval" | "bill" | "open" | "reserved" | "empty";

export function tableTone(
  table: Pick<Table, "status">,
  signals: TableSignals,
): TableTone {
  if (signals.orders > 0) return "approval";
  if (table.status === TableStatus.OCCUPIED)
    return signals.bill > 0 ? "bill" : "open";
  return table.status === TableStatus.RESERVED ? "reserved" : "empty";
}

export type BoardFilter = "all" | "open" | "bill" | "approval" | "empty";
export const BOARD_FILTERS: BoardFilter[] = [
  "all",
  "open",
  "bill",
  "approval",
  "empty",
];

export function matchesFilter(
  filter: BoardFilter,
  table: Table,
  tone: TableTone,
): boolean {
  if (filter === "all") return true;
  // "Open" is every table with guests, whatever else it is asking for.
  if (filter === "open") return table.status === TableStatus.OCCUPIED;
  return tone === filter;
}

export interface TableArea {
  key: string;
  /** Null for tables that belong to no area. */
  name: string | null;
  tables: Table[];
}

/** Tables by area, in the order the areas were set up; the rest come last. */
export function groupByArea(tables: Table[]): TableArea[] {
  const areas = new Map<string, TableArea & { order: number }>();
  for (const table of tables) {
    const name = table.zone?.name ?? (table.section?.trim() || null);
    const key = table.zone?.id ?? name ?? "";
    let area = areas.get(key);
    if (!area) {
      const order = table.zone ? table.zone.sortOrder : name ? 1e6 : 1e7;
      area = { key, name, tables: [], order };
      areas.set(key, area);
    }
    area.tables.push(table);
  }
  return [...areas.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ key, name, tables: list }) => ({ key, name, tables: list }));
}

/** Whole minutes since `from`; never negative when the clocks disagree. */
export function minutesSince(from: string | Date, now: number): number {
  return Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
}
