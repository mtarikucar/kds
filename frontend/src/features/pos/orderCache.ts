import type { QueryClient } from '@tanstack/react-query';

/**
 * Writes order events from the socket into the cached order lists, so the
 * screen changes at once. An event may carry fewer fields than the list (no
 * payments, for example): it is merged into what is there, never put in its
 * place. A refetch right after settles the rest.
 */

interface OrderEvent {
  id: string;
  status?: string;
  tableId?: string | null;
  updatedAt?: string;
}

interface ListFilters {
  tableId?: string;
  status?: string;
}

/** Filters this file knows how to check; a list with any other is left alone. */
const KNOWN_FILTERS = new Set(['tableId', 'status']);

function belongsTo(filters: ListFilters, order: OrderEvent): boolean {
  if (filters.tableId && filters.tableId !== order.tableId) return false;
  return !filters.status || !order.status || filters.status.split(',').includes(order.status);
}

const isFilters = (value: unknown): value is ListFilters =>
  typeof value === 'object' && value !== null;

export function putOrder(queryClient: QueryClient, event: OrderEvent, branchId: string | null) {
  for (const [key, old] of queryClient.getQueriesData<unknown>({ queryKey: ['orders'] })) {
    if (key[2] !== branchId || !old) continue;

    if (!Array.isArray(old)) {
      const single = old as OrderEvent;
      if (single.id === event.id) queryClient.setQueryData(key, { ...single, ...event });
      continue;
    }

    const list = old as OrderEvent[];
    const known = list.find((o) => o.id === event.id);
    const filters: ListFilters | null =
      key[1] === 'pending'
        ? { status: 'PENDING_APPROVAL' }
        : isFilters(key[1])
          ? key[1]
          : null;
    const next = { ...known, ...event };
    // Events can overtake each other; an older one never undoes a newer one.
    if (known?.updatedAt && event.updatedAt && event.updatedAt < known.updatedAt) continue;

    if (filters && !belongsTo(filters, next)) {
      if (known) queryClient.setQueryData(key, list.filter((o) => o.id !== event.id));
    } else if (known) {
      queryClient.setQueryData(key, list.map((o) => (o.id === event.id ? next : o)));
    } else if (filters && Object.keys(filters).every((f) => KNOWN_FILTERS.has(f))) {
      queryClient.setQueryData(key, [next, ...list]);
    }
  }
}

const pending = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();
const BURST_MS = 250;

/**
 * Refetch everything that shows a bill's lines, payments or table. One save
 * sends several events; they share a single refetch.
 */
export function refreshBills(queryClient: QueryClient) {
  clearTimeout(pending.get(queryClient));
  pending.set(
    queryClient,
    setTimeout(() => {
      for (const key of ['orders', 'tables', 'payableItems', 'groupBillSummary']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    }, BURST_MS),
  );
}
