import axios, { type AxiosInstance } from 'axios';
import { API_URL } from '../../lib/env';

/**
 * Self-order kiosk device client. The kiosk has no staff login: it carries a
 * screen token pair minted by a manager on this device, talks to the
 * /v1/display surface with `Authorization: Screen <token>`, and rotates the
 * pair itself through /kiosk/device/refresh when the access token expires.
 */
const STORAGE_KEY = 'hummytummy.kiosk';

export interface KioskTokens {
  id: string;
  screenToken: string;
  refreshToken: string;
  branchId: string;
  tenantId: string;
}

export const readKioskTokens = (): KioskTokens | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as KioskTokens) : null;
  } catch {
    return null;
  }
};

export const saveKioskTokens = (t: KioskTokens) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(t));

export const clearKioskTokens = () => localStorage.removeItem(STORAGE_KEY);

let refreshing: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const current = readKioskTokens();
  if (!current) return false;
  try {
    const { data } = await axios.post(`${API_URL}/kiosk/device/refresh`, {
      refreshToken: current.refreshToken,
    });
    saveKioskTokens({ ...current, screenToken: data.screenToken, refreshToken: data.refreshToken });
    return true;
  } catch {
    return false;
  }
}

export function createKioskClient(onUnpaired: () => void): AxiosInstance {
  const client = axios.create({ baseURL: API_URL });
  client.interceptors.request.use((config) => {
    const tokens = readKioskTokens();
    if (tokens) config.headers.set('Authorization', `Screen ${tokens.screenToken}`);
    return config;
  });
  client.interceptors.response.use(undefined, async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && original && !original._kioskRetried) {
      original._kioskRetried = true;
      refreshing ??= refreshTokens().finally(() => {
        refreshing = null;
      });
      if (await refreshing) return client(original);
      clearKioskTokens();
      onUnpaired();
    }
    return Promise.reject(error);
  });
  return client;
}
