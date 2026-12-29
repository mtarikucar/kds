import { nativePlatform } from '../../lib/native/platform';

/**
 * Pages the phone app does not have.
 *
 * Packages and hardware are sold on the web. Apple and Google want everything
 * sold inside an app to go through their own till, and do not let an app point
 * at another one, so in the app these pages, and every price and button that
 * leads to them, do not exist. The public site has no place in it either.
 */
const NOT_IN_APP =
  /^\/(admin\/(store|license|plan|marketplace|hardware-orders|grow|desktop)|subscription|fiyatlandirma|ozellikler|cozumler|entegrasyonlar|kurumsal|pay|superadmin)(\/|$)/;

export function isMissingInApp(pathname: string): boolean {
  if (NOT_IN_APP.test(pathname)) return true;
  if (!rewardsHere() && /^\/qr-menu\/[^/]+\/loyalty(\/|$)/.test(pathname)) return true;
  // Apple counts opening an account for a paid service as selling it.
  return nativePlatform() === 'ios' && /^\/register(\/|$)/.test(pathname);
}

/** Android may offer to open an account; the iPhone app is for those who have one. */
export const canSignUpHere = (): boolean => nativePlatform() !== 'ios';

/**
 * Points, stamps and the prize wheel are not in the Android app. Google Play
 * files "rewards and points" under financial features, and takes those only
 * from an organization account, which ours is not. The app tells Google it has
 * none, so every screen that shows or spends them must ask here first.
 */
export const rewardsHere = (): boolean => {
  if (nativePlatform() === 'android') return false;
  // The menu preview is a frame inside the app; the app's mark is on the page around it.
  try {
    const { Capacitor } = window.parent as unknown as { Capacitor?: { getPlatform?: () => string } };
    return Capacitor?.getPlatform?.() !== 'android';
  } catch {
    return true; // Framed by someone else's site.
  }
};
