import axios from 'axios';
import type { MenuData } from '../../pages/qr-menu/QRMenuLayout';

/**
 * Every QR screen mounts its own layout, and each mount used to download the
 * whole menu again behind a full-screen spinner. The last answer is kept in
 * memory: the next screen paints at once and refreshes quietly behind.
 */
const cache = new Map<string, { data: MenuData; at: number }>();

export interface MenuSource {
  tenantId?: string;
  subdomain?: string;
  tableId?: string | null;
}

const keyOf = (s: MenuSource) => `${s.subdomain ?? ''}|${s.tenantId ?? ''}|${s.tableId ?? ''}`;

export const cachedMenu = (source: MenuSource): MenuData | null =>
  cache.get(keyOf(source))?.data ?? null;

export const menuAge = (source: MenuSource): number => {
  const hit = cache.get(keyOf(source));
  return hit ? Date.now() - hit.at : Infinity;
};

export async function fetchMenu(source: MenuSource): Promise<MenuData> {
  const api = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
  const path = source.subdomain
    ? `by-subdomain/${encodeURIComponent(source.subdomain)}`
    : source.tenantId;
  const params = new URLSearchParams();
  if (source.tableId) params.set('tableId', source.tableId);
  params.set('t', String(Date.now()));
  const { data } = await axios.get(`${api}/qr-menu/${path}?${params}`);
  cache.set(keyOf(source), { data, at: Date.now() });
  return data;
}

export const clearMenuCache = () => cache.clear();
