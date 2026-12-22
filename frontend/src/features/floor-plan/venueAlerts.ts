import type { BillRequest, Order, WaiterRequest } from '../../types';

export type AlertKind = 'order' | 'bill' | 'waiter';

/** One table waiting for one thing from the staff. */
export interface TableAlert {
  /** Id of the request or of the order waiting for approval. */
  id: string;
  kind: AlertKind;
  tableId: string;
  tableNumber: string;
  since: string;
}

/** Everything the tables are waiting for, longest wait first. */
export function collectAlerts(
  orders: Order[] = [],
  bills: BillRequest[] = [],
  waiters: WaiterRequest[] = [],
): TableAlert[] {
  const of = (kind: AlertKind, list: { id: string; tableId?: string | null; table?: { number: string }; createdAt: string }[]) =>
    list.flatMap((r) =>
      // Takeaway and delivery orders have no table to show them on.
      r.tableId ? [{ id: r.id, kind, tableId: r.tableId, tableNumber: r.table?.number ?? '', since: r.createdAt }] : [],
    );
  return [...of('order', orders), ...of('bill', bills), ...of('waiter', waiters)].sort((a, b) =>
    a.since.localeCompare(b.since),
  );
}

/** What to show above each table: the call that has waited longest. */
export function firstAlertByTable(alerts: TableAlert[]): Map<string, AlertKind> {
  const map = new Map<string, AlertKind>();
  for (const a of alerts) if (!map.has(a.tableId)) map.set(a.tableId, a.kind);
  return map;
}

export const minutesSince = (iso: string, now: number) => Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
