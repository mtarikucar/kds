/**
 * Are we inside the HummyTummy phone app (apps/mobile)?
 *
 * The app's shell puts `window.Capacitor` on the page before any of our code
 * runs, so this needs no import: the web panel carries nothing of the app
 * except this file, everything else sits behind `import('./plugins')`.
 */
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

export function nativePlatform(): 'ios' | 'android' | null {
  const c =
    typeof window === 'undefined'
      ? undefined
      : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!c?.isNativePlatform?.()) return null;
  return c.getPlatform?.() === 'ios' ? 'ios' : 'android';
}

export const isNativeApp = (): boolean => nativePlatform() !== null;
