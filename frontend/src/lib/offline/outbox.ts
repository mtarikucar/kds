import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AxiosInstance } from 'axios';
import { isOfflineError } from './offlineError';
import { isLocalId, type LocalOrderSnapshot } from './localOrder';

/**
 * Offline outbox for the POS. When the server cannot be reached, order and
 * payment writes are stored here (in localStorage, so they survive a reload
 * or a crash) and replayed in order once the connection is back.
 *
 * Every replayed write carries the client's idempotency key, so a write that
 * did reach the server before the connection dropped is not duplicated: the
 * server returns the existing row.
 *
 * Writes that reference an order taken offline use its local id
 * (`local-…`) in the URL; the id is swapped for the server id once that
 * order's create has replayed.
 */

export type OutboxKind =
  | 'createOrder'
  | 'updateOrder'
  | 'createPayment'
  | 'updateTableStatus';

export interface OutboxEntry {
  id: string;
  kind: OutboxKind;
  method: 'post' | 'patch';
  url: string;
  body: Record<string, unknown>;
  branchId: string | null;
  /** For createOrder: the local order id this write produces. */
  localId?: string;
  createdAt: string;
  attempts: number;
  status: 'pending' | 'failed';
  lastError?: string;
}

export interface FlushResult {
  sent: number;
  failed: number;
  /** True when the run stopped because the server is still unreachable. */
  stillOffline: boolean;
}

interface OutboxState {
  entries: OutboxEntry[];
  /** local order id → server order id, filled as creates replay. */
  idMap: Record<string, string>;
  /** Orders taken offline, for the screen and for local receipts. */
  localOrders: Record<string, LocalOrderSnapshot>;
  /** Idempotency keys of orders whose kitchen ticket was printed offline. */
  printedOffline: string[];
  /** Running number for offline order labels (ÇD-1, ÇD-2, …). */
  offlineCounter: number;
  /** When the last request failed for lack of a connection (ms), or null. */
  offlineSince: number | null;
  flushing: boolean;

  enqueue: (entry: Omit<OutboxEntry, 'id' | 'createdAt' | 'attempts' | 'status'>) => OutboxEntry;
  /** Replace the body of a still-pending create (edits to an offline order). */
  replaceCreateBody: (localId: string, body: Record<string, unknown>) => boolean;
  /**
   * Fold another edit of the same bill into the one still waiting. Returns
   * false when there is none, or when a payment was queued after it.
   */
  foldUpdate: (url: string, body: Record<string, unknown>) => boolean;
  saveLocalOrder: (snapshot: LocalOrderSnapshot) => void;
  nextOfflineNumber: () => string;
  markPrintedOffline: (idempotencyKey: string) => void;
  markOffline: () => void;
  markOnline: () => void;
  discard: (id: string) => void;
  retryFailed: () => void;
  /** Resolve local ids in an order id or URL to server ids where known. */
  resolve: (value: string) => string;
  flush: (client: AxiosInstance) => Promise<FlushResult>;
}

const PRINTED_KEEP = 200;
const ID_MAP_KEEP = 500;

function errorMessage(error: unknown): string {
  const anyErr = error as {
    response?: { data?: { message?: unknown } };
    message?: string;
  };
  const msg = anyErr?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  if (typeof msg === 'string') return msg;
  return anyErr?.message ?? 'Unknown error';
}

/** Forget the local view of a server order once no edit of it is waiting. */
function dropSentEdit(
  localOrders: Record<string, LocalOrderSnapshot>,
  entries: OutboxEntry[],
  url: string,
) {
  const id = /^\/orders\/([^/]+)$/.exec(url)?.[1];
  if (!id || isLocalId(id)) return;
  if (!entries.some((e) => e.kind === 'updateOrder' && e.url === url)) delete localOrders[id];
}

export const useOutboxStore = create<OutboxState>()(
  persist(
    (set, get) => ({
      entries: [],
      idMap: {},
      localOrders: {},
      printedOffline: [],
      offlineCounter: 0,
      offlineSince: null,
      flushing: false,

      enqueue: (partial) => {
        const entry: OutboxEntry = {
          ...partial,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          attempts: 0,
          status: 'pending',
        };
        set((s) => ({ entries: [...s.entries, entry] }));
        return entry;
      },

      replaceCreateBody: (localId, body) => {
        const entry = get().entries.find(
          (e) => e.kind === 'createOrder' && e.localId === localId && e.status === 'pending',
        );
        if (!entry) return false;
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === entry.id
              ? {
                  ...e,
                  // Keep the original key and time: it is still one order.
                  body: {
                    ...body,
                    idempotencyKey: e.body.idempotencyKey,
                    offlineCreatedAt: e.body.offlineCreatedAt,
                  },
                }
              : e,
          ),
        }));
        return true;
      },

      foldUpdate: (url, body) => {
        if (get().flushing) return false;
        const mine = get().entries.filter(
          (e) => e.status === 'pending' && (e.url === url || e.url.startsWith(`${url}/`)),
        );
        const last = mine[mine.length - 1];
        if (last?.kind !== 'updateOrder') return false;
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === last.id
              ? {
                  ...e,
                  // Both edits started from the rows the server last sent.
                  body: { ...e.body, ...body, baseItems: e.body.baseItems },
                }
              : e,
          ),
        }));
        return true;
      },

      saveLocalOrder: (snapshot) =>
        set((s) => ({ localOrders: { ...s.localOrders, [snapshot.id]: snapshot } })),

      nextOfflineNumber: () => {
        const n = get().offlineCounter + 1;
        set({ offlineCounter: n });
        return `ÇD-${n}`;
      },

      markPrintedOffline: (key) =>
        set((s) => ({
          printedOffline: [...s.printedOffline, key].slice(-PRINTED_KEEP),
        })),

      markOffline: () => set((s) => ({ offlineSince: s.offlineSince ?? Date.now() })),
      markOnline: () => set({ offlineSince: null }),

      discard: (id) =>
        set((s) => {
          const entry = s.entries.find((e) => e.id === id);
          const localOrders = { ...s.localOrders };
          if (entry?.kind === 'createOrder' && entry.localId) {
            delete localOrders[entry.localId];
          }
          const entries = s.entries.filter((e) => e.id !== id);
          if (entry) dropSentEdit(localOrders, entries, entry.url);
          return { entries, localOrders };
        }),

      retryFailed: () =>
        set((s) => ({
          entries: s.entries.map((e) =>
            e.status === 'failed' ? { ...e, status: 'pending', lastError: undefined } : e,
          ),
        })),

      resolve: (value) => {
        const { idMap } = get();
        return value.replace(/local-[0-9a-f-]{36}/g, (m) => idMap[m] ?? m);
      },

      flush: async (client) => {
        if (get().flushing) return { sent: 0, failed: 0, stillOffline: false };
        set({ flushing: true });
        let sent = 0;
        let failed = 0;
        let stillOffline = false;
        try {
          // Snapshot the ids up front; entries added during the run are
          // picked up by the next run.
          const ids = get()
            .entries.filter((e) => e.status === 'pending')
            .map((e) => e.id);
          for (const id of ids) {
            const entry = get().entries.find((e) => e.id === id);
            if (!entry || entry.status !== 'pending') continue;

            const url = get().resolve(entry.url);
            if (/local-[0-9a-f-]{36}/.test(url)) {
              // The order this write belongs to never reached the server
              // (its create failed). Park it with an explanation.
              failed += 1;
              set((s) => ({
                entries: s.entries.map((e) =>
                  e.id === id
                    ? {
                        ...e,
                        status: 'failed',
                        lastError: 'Bağlı olduğu sipariş gönderilemedi',
                      }
                    : e,
                ),
              }));
              continue;
            }

            try {
              const res = await client.request({
                method: entry.method,
                url,
                data: entry.body,
                headers: entry.branchId ? { 'X-Branch-Id': entry.branchId } : undefined,
              });
              sent += 1;
              set((s) => {
                const idMap = { ...s.idMap };
                const localOrders = { ...s.localOrders };
                if (entry.localId && res?.data?.id) {
                  idMap[entry.localId] = String(res.data.id);
                  delete localOrders[entry.localId];
                }
                const entries = s.entries.filter((e) => e.id !== id);
                dropSentEdit(localOrders, entries, url);
                const keys = Object.keys(idMap);
                for (const k of keys.slice(0, Math.max(0, keys.length - ID_MAP_KEEP))) {
                  delete idMap[k];
                }
                return {
                  entries,
                  idMap,
                  localOrders,
                };
              });
            } catch (error) {
              if (isOfflineError(error)) {
                stillOffline = true;
                set((s) => ({
                  entries: s.entries.map((e) =>
                    e.id === id ? { ...e, attempts: e.attempts + 1 } : e,
                  ),
                }));
                break;
              }
              failed += 1;
              set((s) => ({
                entries: s.entries.map((e) =>
                  e.id === id
                    ? {
                        ...e,
                        attempts: e.attempts + 1,
                        status: 'failed',
                        lastError: errorMessage(error),
                      }
                    : e,
                ),
              }));
            }
          }
        } finally {
          set({ flushing: false });
          if (stillOffline) get().markOffline();
          else get().markOnline();
        }
        return { sent, failed, stillOffline };
      },
    }),
    {
      name: 'ht-offline-outbox',
      version: 1,
      partialize: (s) => ({
        entries: s.entries,
        idMap: s.idMap,
        localOrders: s.localOrders,
        printedOffline: s.printedOffline,
        offlineCounter: s.offlineCounter,
      }),
    },
  ),
);

export function pendingCount(entries: OutboxEntry[]): number {
  return entries.filter((e) => e.status === 'pending').length;
}

export function failedCount(entries: OutboxEntry[]): number {
  return entries.filter((e) => e.status === 'failed').length;
}

export { isLocalId };
