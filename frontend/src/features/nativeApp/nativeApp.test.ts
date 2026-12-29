import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  platform: 'ios' as 'ios' | 'android' | null,
  receive: 'prompt',
  on: {} as Record<string, (data: unknown) => unknown>,
  register: vi.fn(),
  unregister: vi.fn().mockResolvedValue(undefined),
  print: vi.fn().mockResolvedValue(undefined),
  post: vi.fn(),
  put: vi.fn(),
}));
vi.mock('../../lib/native/platform', () => ({ nativePlatform: () => h.platform, isNativeApp: () => true }));
vi.mock('../../lib/api', () => ({ default: { post: h.post, put: h.put } }));
vi.mock('../../lib/native/plugins', () => ({
  App: { getInfo: async () => ({ version: '1.0.0' }) },
  Hummy: { print: h.print },
  PushNotifications: {
    addListener: async (name: string, fn: (data: unknown) => unknown) => void (h.on[name] = fn),
    checkPermissions: async () => ({ receive: h.receive }),
    requestPermissions: async () => ({ receive: h.receive }),
    createChannel: vi.fn(),
    register: h.register,
    unregister: h.unregister,
  },
}));

import { NoPrinterError, printOnPhone, savePrinter } from '../../lib/native/printer';
import { canSignUpHere, isMissingInApp, rewardsHere } from './appPages';
import { allowPush, setMuted, startPush, stopPush, tapPath, usePush } from './push';
import { isOlder } from './version';

beforeEach(() => {
  h.platform = 'ios';
  h.receive = 'prompt';
  vi.clearAllMocks();
  localStorage.clear();
  usePush.setState({ status: 'off', token: null, muted: [], askedLater: false });
});
afterEach(() => vi.unstubAllEnvs());

describe('pages the app does not have', () => {
  it.each(['/admin/store', '/admin/store/abc', '/admin/license', '/subscription/plans', '/fiyatlandirma'])(
    '%s sells something',
    (path) => expect(isMissingInApp(path)).toBe(true),
  );
  it.each(['/dashboard', '/pos', '/admin/settings/account', '/admin/stock', '/privacy', '/ekran', '/demo'])(
    '%s stays',
    (path) => expect(isMissingInApp(path)).toBe(false),
  );
  it('opens accounts on Android only', () => {
    expect([isMissingInApp('/register'), canSignUpHere()]).toEqual([true, false]);
    h.platform = 'android';
    expect([isMissingInApp('/register'), canSignUpHere()]).toEqual([false, true]);
  });
  it('shows points, stamps and the wheel everywhere but in the Android app', () => {
    const page = '/qr-menu/t1/loyalty';
    expect([rewardsHere(), isMissingInApp(page)]).toEqual([true, false]);
    h.platform = 'android';
    expect([rewardsHere(), isMissingInApp(page)]).toEqual([false, true]);
    // The menu preview is a frame: only the page around it knows it is the app.
    h.platform = null;
    vi.stubGlobal('parent', { Capacitor: { getPlatform: () => 'android' } });
    expect(rewardsHere()).toBe(false);
    vi.unstubAllGlobals();
    expect(rewardsHere()).toBe(true);
  });
});

it('compares versions as numbers', () => {
  expect(isOlder('1.9.3', '1.10.0')).toBe(true);
  expect(isOlder('1.10.0', '1.9.3')).toBe(false);
  expect(isOlder('1.0.0', '1.0')).toBe(false);
});

describe('notifications', () => {
  it('a tap opens pages of the app and nothing else', () => {
    expect(tapPath({ path: '/pos?table=4' })).toBe('/pos?table=4');
    expect(tapPath({ path: '//evil.example' })).toBeNull();
    expect(tapPath({ path: 'https://evil.example' })).toBeNull();
    expect(tapPath(undefined)).toBeNull();
  });

  it('stays quiet while the server cannot send', async () => {
    await startPush({ ios: false, android: true }, vi.fn());
    expect(usePush.getState().status).toBe('off');
  });

  it('never registers an Android build that has no Google settings', async () => {
    h.platform = 'android';
    h.receive = 'granted';
    await startPush({ ios: true, android: true }, vi.fn());
    expect(h.register).not.toHaveBeenCalled();
  });

  it('asks first, then registers, mutes a kind, and forgets on sign-out', async () => {
    const openPage = vi.fn();
    await startPush({ ios: true, android: false }, openPage);
    expect(usePush.getState().status).toBe('ask');
    expect(h.register).not.toHaveBeenCalled();

    h.receive = 'granted';
    await allowPush();
    expect(h.register).toHaveBeenCalledTimes(1);

    h.post.mockResolvedValue({ data: { muted: [] } });
    await h.on.registration({ value: 'tok' });
    expect(usePush.getState()).toMatchObject({ status: 'on', token: 'tok' });

    h.on.pushNotificationActionPerformed({ notification: { data: { path: '/kitchen' } } });
    expect(openPage).toHaveBeenCalledWith('/kitchen');

    h.put.mockRejectedValueOnce(new Error('offline'));
    await expect(setMuted('order', true)).rejects.toThrow();
    expect(usePush.getState().muted).toEqual([]);
    await setMuted('order', true);
    expect(h.put).toHaveBeenLastCalledWith('/mobile/devices/muted', { token: 'tok', muted: ['order'] });

    await stopPush();
    expect(h.unregister).toHaveBeenCalledTimes(1);
    expect(usePush.getState()).toMatchObject({ status: 'off', token: null });
  });
});

describe('receipt printer of the phone', () => {
  it('says so when none was chosen', async () => {
    await expect(printOnPhone(new Uint8Array([1]))).rejects.toBeInstanceOf(NoPrinterError);
  });
  it('prints over the network and over Bluetooth', async () => {
    savePrinter({ kind: 'network', host: '192.168.1.50', port: 9100 });
    await printOnPhone(new Uint8Array([27, 64]));
    expect(h.print).toHaveBeenLastCalledWith({ data: 'G0A=', host: '192.168.1.50', port: 9100 });
    savePrinter({ kind: 'bluetooth', address: 'AA', name: 'x' });
    await printOnPhone(new Uint8Array([27, 64]));
    expect(h.print).toHaveBeenLastCalledWith({ data: 'G0A=', address: 'AA' });
  });
});
