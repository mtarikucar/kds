import { create } from 'zustand';
import api from '../../lib/api';
import i18n from '../../i18n/config';
import { nativePlatform } from '../../lib/native/platform';

/** Same names as on the server (mobile-push.kinds.ts). */
export const PUSH_KINDS = ['order', 'kitchen', 'call', 'delivery', 'notice'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

interface PushState {
  /**
   * off: nothing to offer (web, or the server has no key yet).
   * ask: the phone has not been asked. denied: switched off in the phone.
   */
  status: 'off' | 'ask' | 'denied' | 'on';
  token: string | null;
  muted: string[];
  askedLater: boolean;
}

const LATER_KEY = 'ht.push.later';

export const usePush = create<PushState>(() => ({
  status: 'off',
  token: null,
  muted: [],
  askedLater: false,
}));

/** Which page a tapped notification opens. Only pages of the app itself. */
export const tapPath = (data: unknown): string | null => {
  const path = (data as { path?: unknown } | null)?.path;
  return typeof path === 'string' && /^\/(?!\/)[\w/?=&-]*$/.test(path) ? path : null;
};

let listening = false;

async function listen(openPage: (path: string) => void) {
  if (listening) return;
  listening = true;
  const { App, PushNotifications } = await import('../../lib/native/plugins');
  await PushNotifications.addListener('registration', async ({ value }) => {
    try {
      const { version } = await App.getInfo();
      const { data } = await api.post<{ muted: string[] }>('/mobile/devices', {
        token: value,
        platform: nativePlatform(),
        locale: i18n.language,
        appVersion: version,
      });
      usePush.setState({ status: 'on', token: value, muted: data.muted });
    } catch {
      // Offline or signed out meanwhile: the next start registers again.
    }
  });
  await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const path = tapPath(notification.data);
    if (path) openPage(path);
  });
}

async function register() {
  const { PushNotifications } = await import('../../lib/native/plugins');
  if (nativePlatform() === 'android') {
    // A channel is what a person sees, and can silence, in the phone's settings.
    for (const id of PUSH_KINDS) {
      await PushNotifications.createChannel({
        id,
        name: i18n.t(`mobile:push.kinds.${id}`),
        importance: id === 'notice' ? 3 : 5,
        visibility: 1,
        vibration: true,
      });
    }
  }
  await PushNotifications.register();
}

/** Call once someone is signed in. Asks nothing by itself. */
export async function startPush(serverCan: { ios: boolean; android: boolean }, openPage: (path: string) => void) {
  const platform = nativePlatform();
  if (!platform || !serverCan[platform]) return;
  // Without Google's settings file in the build, registering ends the app.
  if (platform === 'android' && import.meta.env.VITE_PUSH_ANDROID !== 'true') return;
  await listen(openPage);
  const { PushNotifications } = await import('../../lib/native/plugins');
  const { receive } = await PushNotifications.checkPermissions();
  if (receive === 'granted') return register();
  usePush.setState({
    status: receive === 'denied' ? 'denied' : 'ask',
    askedLater: localStorage.getItem(LATER_KEY) === '1',
  });
}

export async function allowPush() {
  const { PushNotifications } = await import('../../lib/native/plugins');
  const { receive } = await PushNotifications.requestPermissions();
  if (receive === 'granted') await register();
  else usePush.setState({ status: 'denied' });
}

export function notNow() {
  localStorage.setItem(LATER_KEY, '1');
  usePush.setState({ askedLater: true });
}

/** After a sign-out this phone must fall silent, with or without a connection. */
export async function stopPush() {
  if (usePush.getState().status !== 'on') return;
  usePush.setState({ status: 'off', token: null, muted: [] });
  const { PushNotifications } = await import('../../lib/native/plugins');
  await PushNotifications.unregister().catch(() => undefined);
}

export async function setMuted(kind: PushKind, silent: boolean) {
  const { token, muted: before } = usePush.getState();
  if (!token) return;
  const muted = silent ? [...before, kind] : before.filter((k) => k !== kind);
  usePush.setState({ muted });
  try {
    await api.put('/mobile/devices/muted', { token, muted });
  } catch (error) {
    usePush.setState({ muted: before });
    throw error;
  }
}
