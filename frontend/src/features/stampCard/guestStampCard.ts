import axios from 'axios';

/**
 * Guest side of the damga kartı. The card lives on the guest's phone as a
 * random member token in localStorage (per business); no login, no phone
 * lookup. The server only stores the token's hash.
 */
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
const key = (tenantId: string) => `stampcard:${tenantId}`;

export interface GuestStampCardView {
  enabled: boolean;
  stampsRequired: number;
  rewardLabel: string;
  stamps: number;
  rewardsAvailable: number;
  progress: number;
  bonusMultiplier: number;
  bonusWindows: { daysOfWeek: number[]; startTime: string; endTime: string; multiplier: number }[];
}

export interface GuestCard {
  code: string;
  name: string;
  card: GuestStampCardView;
}

export const getStoredToken = (tenantId: string): string | null => {
  try {
    return localStorage.getItem(key(tenantId));
  } catch {
    return null;
  }
};

export const storeToken = (tenantId: string, token: string) => {
  try {
    localStorage.setItem(key(tenantId), token);
  } catch {
    /* private mode: the card still works for this page view */
  }
};

export const forgetToken = (tenantId: string) => {
  try {
    localStorage.removeItem(key(tenantId));
  } catch {
    /* ignore */
  }
};

export async function fetchStampCardInfo(tenantId: string) {
  const res = await axios.get<GuestStampCardView | { enabled: false }>(
    `${API_URL}/customer-public/stamp-card/info`,
    { params: { tenantId } },
  );
  return res.data;
}

export async function joinStampCard(tenantId: string, name: string, sessionId: string | null) {
  const res = await axios.post<GuestCard & { token: string }>(
    `${API_URL}/customer-public/stamp-card/join`,
    { tenantId, name: name.trim() || undefined, ...(sessionId ? { sessionId } : {}) },
  );
  storeToken(tenantId, res.data.token);
  return res.data;
}

export async function fetchMyStampCard(tenantId: string, token: string) {
  const res = await axios.get<GuestCard & { recent: { type: string; delta: number; createdAt: string }[] }>(
    `${API_URL}/customer-public/stamp-card/me`,
    { params: { tenantId, token } },
  );
  return res.data;
}

const linked = new Set<string>();

/** Attach the card to this visit so the guest's paid orders earn stamps. */
export async function linkStampCardToSession(tenantId: string, sessionId: string) {
  const token = getStoredToken(tenantId);
  if (!token || linked.has(sessionId)) return;
  linked.add(sessionId);
  try {
    await axios.post(`${API_URL}/customer-public/stamp-card/link`, { sessionId, token });
  } catch (err: any) {
    linked.delete(sessionId);
    // A card deleted on the server: forget it so the guest can make a new one.
    if (err?.response?.status === 401) forgetToken(tenantId);
  }
}

// ---------------------------------------------------------------- wheel

export interface GuestWheel {
  enabled: boolean;
  slices?: { label: string; win: boolean }[];
  cooldownDays?: number;
  validDays?: number;
  nextSpinAt?: string | null;
  prizes?: { prizeLabel: string; code: string; expiresAt: string }[];
}

export interface SpinResult {
  index: number;
  label: string;
  win: boolean;
  code: string | null;
  expiresAt: string | null;
  nextSpinAt: string;
}

export async function fetchWheel(tenantId: string) {
  const token = getStoredToken(tenantId);
  const res = await axios.get<GuestWheel>(`${API_URL}/customer-public/wheel`, {
    params: { tenantId, ...(token ? { token } : {}) },
  });
  return res.data;
}

/** Spin; creates the guest's member card first when the phone has none. */
export async function spinWheel(tenantId: string, sessionId: string | null) {
  let token = getStoredToken(tenantId);
  if (!token) {
    const joined = await joinStampCard(tenantId, '', sessionId);
    token = joined.token;
  }
  const res = await axios.post<SpinResult>(`${API_URL}/customer-public/wheel/spin`, {
    tenantId,
    token,
  });
  return res.data;
}
