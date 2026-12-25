import { isNativeApp } from './platform';

/**
 * The phone app's refresh token.
 *
 * On the web it is an httpOnly cookie no script can read. The app cannot use
 * that cookie (its pages have their own origin, and iOS drops third-party
 * cookies), so the server hands the token over in the body and it lives in the
 * phone's Keychain / Keystore, never in localStorage.
 */
const KEY = 'refresh-token';

// One at a time and in order: a logout must not be overtaken by the save of
// a refresh that was still on its way.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

export const readRefreshToken = (): Promise<string | null> =>
  inOrder(async () => {
    const { Hummy } = await import('./plugins');
    return (await Hummy.secureGet({ key: KEY })).value || null;
  });

export const saveRefreshToken = (value: string): Promise<void> =>
  inOrder(async () => {
    const { Hummy } = await import('./plugins');
    await Hummy.secureSet({ key: KEY, value });
  });

export const forgetRefreshToken = (): Promise<void> =>
  inOrder(async () => {
    const { Hummy } = await import('./plugins');
    await Hummy.secureRemove({ key: KEY });
  });

/**
 * Take the refresh token out of an answer from /auth/* and put it away.
 * Does nothing on the web, where the body never carries one.
 */
export async function keepSession(body: unknown): Promise<void> {
  if (!isNativeApp() || !body || typeof body !== 'object') return;
  const answer = body as { refreshToken?: unknown };
  if (typeof answer.refreshToken !== 'string' || !answer.refreshToken) return;
  const token = answer.refreshToken;
  delete answer.refreshToken;
  await saveRefreshToken(token);
}
