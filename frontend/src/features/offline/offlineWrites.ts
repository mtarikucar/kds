import type { QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { HardwareService, isTauri } from '../../lib/tauri';
import { useOutboxStore } from '../../lib/offline/outbox';
import {
  buildLocalKitchenTicket,
  buildLocalReceipt,
  isLocalId,
  localTotals,
  newLocalId,
  snapshotFromServerOrder,
  toLocalOrder,
  type LocalLine,
  type LocalOrderSnapshot,
} from '../../lib/offline/localOrder';

/**
 * The offline half of the POS write hooks: what happens when an order,
 * an order edit, a payment or a table status change cannot reach the server.
 * The write goes into the outbox, the screen gets a local result to keep
 * working with, and on the desktop app the kitchen ticket and receipt are
 * printed locally.
 */

/** Extra, client-only fields the POS passes so an offline order can be shown and printed. */
export interface OfflineOrderExtras {
  offlineLines?: LocalLine[];
  offlineTableNumber?: string | null;
  /** The cart as it was, and the cover + service charge it showed. */
  offlineCart?: unknown[];
  offlineCharges?: number;
}

/** Time limit for POS writes, so a dead uplink turns into "offline" quickly. */
export const POS_WRITE_TIMEOUT_MS = 15_000;

export function splitOfflineExtras<T extends OfflineOrderExtras>(data: T) {
  const { offlineLines, offlineTableNumber, offlineCart, offlineCharges, ...body } = data;
  return { extras: { offlineLines, offlineTableNumber, offlineCart, offlineCharges }, body };
}

function notifyQueued() {
  toast.warning(
    i18n.t(
      'pos:offline.queued',
      'Bağlantı yok: işlem bu cihazda kaydedildi, bağlantı gelince otomatik gönderilecek.',
    ),
  );
}

function lineKey(l: LocalLine): string {
  const mods = (l.modifiers ?? []).map((m) => `${m.name}x${m.quantity}`).sort().join(',');
  return `${l.productId}|${mods}|${l.notes ?? ''}`;
}

/** Lines (or extra quantity) in `next` that were not in `prev`. */
export function addedLines(prev: LocalLine[], next: LocalLine[]): LocalLine[] {
  const remaining = new Map<string, number>();
  for (const l of prev) remaining.set(lineKey(l), (remaining.get(lineKey(l)) ?? 0) + l.quantity);
  const out: LocalLine[] = [];
  for (const l of next) {
    const k = lineKey(l);
    const had = remaining.get(k) ?? 0;
    const extra = l.quantity - had;
    remaining.set(k, Math.max(0, had - l.quantity));
    if (extra > 0) out.push({ ...l, quantity: extra });
  }
  return out;
}

function printKitchen(snapshot: LocalOrderSnapshot) {
  if (!isTauri() || snapshot.lines.length === 0) return;
  const printerId = useUiStore.getState().defaultKitchenPrinterId;
  if (!printerId) return;
  HardwareService.printKitchenOrder(printerId, buildLocalKitchenTicket(snapshot)).catch(() => {
    toast.error(
      i18n.t('pos.kitchen.printFailed', 'Kitchen ticket print failed — reprint from the order.'),
    );
  });
}

function findCachedServerOrder(queryClient: QueryClient, id: string) {
  for (const [, data] of queryClient.getQueriesData<unknown>({ queryKey: ['orders'] })) {
    const list = Array.isArray(data) ? data : data ? [data] : [];
    for (const o of list as Array<{ id?: string }>) {
      if (o && o.id === id) return o as Parameters<typeof snapshotFromServerOrder>[0];
    }
  }
  return null;
}

function tenantCurrency(queryClient: QueryClient): string {
  for (const [, data] of queryClient.getQueriesData<{ currency?: string }>({
    queryKey: ['tenantSettings'],
  })) {
    if (data?.currency) return data.currency;
  }
  return 'TRY';
}

export function queueCreateOrder(
  body: Record<string, unknown>,
  extras: OfflineOrderExtras,
  branchId: string | null,
) {
  const store = useOutboxStore.getState();
  const localId = newLocalId();
  const createdAt = new Date().toISOString();
  const snapshot: LocalOrderSnapshot = {
    id: localId,
    orderNumber: store.nextOfflineNumber(),
    type: String(body.type ?? 'DINE_IN'),
    tableId: (body.tableId as string | undefined) ?? null,
    tableNumber: extras.offlineTableNumber ?? null,
    customerName: (body.customerName as string | undefined) ?? null,
    notes: (body.notes as string | undefined) ?? null,
    discount: Number(body.discount ?? 0),
    lines: extras.offlineLines ?? [],
    createdAt,
    guestCount: (body.guestCount as number | undefined) ?? null,
    charges: extras.offlineCharges,
    cart: extras.offlineCart,
  };
  store.saveLocalOrder(snapshot);
  store.enqueue({
    kind: 'createOrder',
    method: 'post',
    url: '/orders',
    body: { ...body, offlineCreatedAt: createdAt },
    branchId,
    localId,
  });
  store.markOffline();
  if (typeof body.idempotencyKey === 'string') store.markPrintedOffline(body.idempotencyKey);
  printKitchen(snapshot);
  notifyQueued();
  return toLocalOrder(snapshot);
}

export function queueUpdateOrder(
  id: string,
  body: Record<string, unknown>,
  extras: OfflineOrderExtras,
  branchId: string | null,
  queryClient: QueryClient,
) {
  const store = useOutboxStore.getState();
  const serverId = store.resolve(id);

  // Previous view of the order, to print only what was added.
  const prev: LocalOrderSnapshot | null =
    store.localOrders[id] ??
    (() => {
      const cached = findCachedServerOrder(queryClient, serverId);
      return cached ? snapshotFromServerOrder(cached) : null;
    })();

  const next: LocalOrderSnapshot = {
    id,
    orderNumber: prev?.orderNumber ?? '',
    type: String(body.type ?? prev?.type ?? 'DINE_IN'),
    tableId: (body.tableId as string | undefined) ?? prev?.tableId ?? null,
    tableNumber: extras.offlineTableNumber ?? prev?.tableNumber ?? null,
    customerName: (body.customerName as string | undefined) ?? prev?.customerName ?? null,
    notes: (body.notes as string | undefined) ?? prev?.notes ?? null,
    discount: Number(body.discount ?? prev?.discount ?? 0),
    lines: extras.offlineLines ?? prev?.lines ?? [],
    createdAt: prev?.createdAt ?? new Date().toISOString(),
    guestCount: (body.guestCount as number | undefined) ?? prev?.guestCount ?? null,
    charges: extras.offlineCharges ?? prev?.charges,
    paid: prev?.paid,
    cart: extras.offlineCart ?? prev?.cart,
  };

  // An order that itself is still waiting in the outbox: fold the edit into
  // its create, so the server receives one order with the final content.
  const folded = isLocalId(id) && store.replaceCreateBody(id, body);
  // Until the edit is sent, this is what the bill looks like (withWaitingWrites).
  store.saveLocalOrder(next);
  if (!folded && ( isLocalId(id) || !store.foldUpdate(`/orders/${id}`, body))) {
    const url = `/orders/${id}`;
    // An earlier edit still waiting will have changed the rows by the time
    // this one is sent, so it can not be checked against them.
    const waiting = store.entries.some((e) => e.kind === 'updateOrder' && e.url === url);
    const { baseItems, ...rest } = body;
    store.enqueue({
      kind: 'updateOrder',
      method: 'patch',
      url,
      body: waiting || isLocalId(id) || !baseItems ? rest : body,
      branchId,
    });
  }
  store.markOffline();

  if (prev) {
    const added = addedLines(prev.lines, next.lines);
    if (added.length > 0) printKitchen({ ...next, lines: added });
  }
  notifyQueued();
  return toLocalOrder(next);
}

export function queueCreatePayment(
  orderId: string,
  body: Record<string, unknown>,
  branchId: string | null,
  queryClient: QueryClient,
) {
  const store = useOutboxStore.getState();
  const paidAt = new Date().toISOString();
  store.enqueue({
    kind: 'createPayment',
    method: 'post',
    url: `/orders/${orderId}/payments`,
    body: { ...body, offlineCreatedAt: paidAt },
    branchId,
  });
  store.markOffline();
  notifyQueued();

  const snapshot =
    store.localOrders[orderId] ??
    (() => {
      const cached = findCachedServerOrder(queryClient, store.resolve(orderId));
      return cached ? snapshotFromServerOrder(cached) : null;
    })();

  const amount = Number(body.amount ?? (snapshot ? localTotals(snapshot).finalAmount : 0));
  const receiptSnapshot = snapshot
    ? buildLocalReceipt({
        snapshot,
        restaurantName: useAuthStore.getState().user?.tenantName ?? '',
        currency: tenantCurrency(queryClient),
        method: String(body.method ?? ''),
        amount,
        transactionId: (body.transactionId as string | undefined) ?? null,
        paidAt,
      })
    : undefined;

  return {
    id: newLocalId(),
    orderId,
    amount,
    method: String(body.method ?? ''),
    status: 'COMPLETED',
    transactionId: (body.transactionId as string | undefined) ?? null,
    paidAt,
    createdAt: paidAt,
    receiptSnapshot,
    isOffline: true as const,
  };
}

export function queueTableStatus(id: string, status: string, branchId: string | null) {
  const store = useOutboxStore.getState();
  store.enqueue({
    kind: 'updateTableStatus',
    method: 'patch',
    url: `/tables/${id}/status`,
    body: { status },
    branchId,
  });
  store.markOffline();
  return { id, status, isOffline: true as const };
}
