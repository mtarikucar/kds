/**
 * Where the HummyTummy phone app's pages come from. The app carries its own
 * copy of the web app and serves it from inside the phone: iOS under the
 * `capacitor:` scheme, Android under https. `app.` is a reserved label that is
 * never handed to a restaurant and answers nothing on the internet, so no web
 * page can have one of these origins.
 */
const MOBILE_APP_ORIGINS: readonly string[] = [
  "capacitor://app.hummytummy.com",
  "https://app.hummytummy.com",
];

export function isMobileAppOrigin(origin: string | undefined): boolean {
  return !!origin && MOBILE_APP_ORIGINS.includes(origin);
}
