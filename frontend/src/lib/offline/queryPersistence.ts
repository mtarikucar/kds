import { dehydrate, hydrate, type Query, type QueryClient } from '@tanstack/react-query';

/**
 * Keeps the data the POS needs to work without a connection (menu, tables,
 * floor plan, settings, entitlements) in localStorage, and puts it back into
 * the query cache when the app starts. With it, a terminal that is reloaded
 * or started while the internet is down still shows its menu and tables.
 *
 * Only allow-listed queries are stored: order lists, reports and the like
 * change too fast to be useful from a cache and would fill the storage.
 */

export const PERSISTED_QUERY_ROOTS = new Set<string>([
  'categories',
  'products',
  'collections',
  'modifier-groups',
  'modifiers',
  'product-modifiers',
  'tables',
  'floorPlan',
  'posSettings',
  'tenantSettings',
  'entitlements',
  'branches',
  'profile',
  'my-profile',
  'paymentTerminals',
  'paymentTerminalActive',
]);

const STORAGE_KEY = 'ht-query-cache';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Stay well below the ~5 MB localStorage quota shared with the rest of the app. */
const MAX_BYTES = 2_500_000;

interface Stored {
  buster: string;
  savedAt: number;
  state: ReturnType<typeof dehydrate>;
}

export function shouldPersistQuery(query: Query): boolean {
  const root = query.queryKey[0];
  return (
    typeof root === 'string' &&
    PERSISTED_QUERY_ROOTS.has(root) &&
    query.state.status === 'success' &&
    query.state.data !== undefined
  );
}

/**
 * Restore the stored cache. `buster` ties the copy to the signed-in user and
 * the app build, so a different user on the same terminal, or a new release
 * with different response shapes, never sees stale data.
 */
export function restoreQueryCache(client: QueryClient, buster: string, storage: Storage = localStorage): boolean {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const stored = JSON.parse(raw) as Stored;
    if (stored.buster !== buster || Date.now() - stored.savedAt > MAX_AGE_MS) {
      storage.removeItem(STORAGE_KEY);
      return false;
    }
    hydrate(client, stored.state);
    return true;
  } catch {
    return false;
  }
}

export function saveQueryCache(client: QueryClient, buster: string, storage: Storage = localStorage): void {
  try {
    const state = dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery });
    const payload = JSON.stringify({ buster, savedAt: Date.now(), state } satisfies Stored);
    if (payload.length > MAX_BYTES) return;
    storage.setItem(STORAGE_KEY, payload);
  } catch {
    // Quota or serialisation problems must never break the app.
  }
}

export function clearQueryCache(storage: Storage = localStorage): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Save the allow-listed cache shortly after it changes. Returns an
 * unsubscribe function.
 */
export function startQueryCachePersistence(
  client: QueryClient,
  getBuster: () => string | null,
  delayMs = 2000,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' && event.type !== 'removed') return;
    if (!shouldPersistQuery(event.query) && event.type !== 'removed') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const buster = getBuster();
      if (buster) saveQueryCache(client, buster);
    }, delayMs);
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}
