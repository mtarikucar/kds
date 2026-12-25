/**
 * Everything that talks to the phone. Import this only as
 * `await import('./plugins')`, so the web panel never downloads it.
 */
import { registerPlugin } from '@capacitor/core';

export { App } from '@capacitor/app';
export { Browser } from '@capacitor/browser';
export { Directory, Filesystem } from '@capacitor/filesystem';
export { PushNotifications } from '@capacitor/push-notifications';
export { Share } from '@capacitor/share';
export { SplashScreen } from '@capacitor/splash-screen';

export interface NativePrinter {
  name: string;
  address: string;
  /** The till's own printer (Sunmi and alike), not one the user paired. */
  builtIn: boolean;
}

/** Our own plugin: apps/mobile/ios/App/App/Hummy.swift and android Hummy.kt. */
export interface HummyPlugin {
  /** Keychain on iOS, a Keystore key on Android. */
  secureGet(o: { key: string }): Promise<{ value: string | null }>;
  secureSet(o: { key: string; value: string }): Promise<void>;
  secureRemove(o: { key: string }): Promise<void>;
  /** Colours behind the clock (top) and the home bar (bottom). */
  setBars(o: { top: string; bottom: string; darkTop: boolean; darkBottom: boolean }): Promise<void>;
  /** Raw bytes to a receipt printer: `host` for the network, `address` for Bluetooth. */
  print(o: { data: string; host?: string; port?: number; address?: string }): Promise<void>;
  /** Paired Bluetooth printers. Android only; asks for the permission. */
  listPrinters(): Promise<{ printers: NativePrinter[] }>;
  keepAwake(o: { on: boolean }): Promise<void>;
}

export const Hummy = registerPlugin<HummyPlugin>('Hummy');
