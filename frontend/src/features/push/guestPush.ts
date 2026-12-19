import { API_URL } from '../../lib/env';
import { getStoredToken } from '../stampCard/guestStampCard';

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;

const scopeFor = (tenantId: string) => `/push/${tenantId}/`;

function b64ToBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration(tenantId: string, create: boolean) {
  const existing = await navigator.serviceWorker.getRegistration(scopeFor(tenantId));
  if (existing || !create) return existing ?? null;
  const reg = await navigator.serviceWorker.register('/push-sw.js', { scope: scopeFor(tenantId) });
  // Wait until it is active: PushManager.subscribe needs an active worker.
  const sw = reg.installing || reg.waiting;
  if (sw && !reg.active) {
    await new Promise<void>((resolve) => {
      const done = () => sw.state === 'activated' && resolve();
      sw.addEventListener('statechange', done);
      done();
    });
  }
  return reg;
}

export async function pushState(tenantId: string): Promise<PushState> {
  const supported =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration(tenantId, false).catch(() => null);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  return sub ? 'on' : 'off';
}

async function post(path: string, body: unknown) {
  const r = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function enablePush(tenantId: string): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await registration(tenantId, true);
  if (!reg) return 'unsupported';
  const { publicKey } = await (await fetch(`${API_URL}/customer-public/push/key`)).json();
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToBytes(publicKey) as BufferSource,
    }));
  await post('/customer-public/push/subscribe', {
    tenantId,
    token: getStoredToken(tenantId) || undefined,
    origin: window.location.origin,
    subscription: sub.toJSON(),
  });
  return 'on';
}

export async function disablePush(tenantId: string): Promise<PushState> {
  const reg = await registration(tenantId, false);
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await post('/customer-public/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return 'off';
}
