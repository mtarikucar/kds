/**
 * Address of a content page (/ozellikler, /cozumler). On hummytummy.com and
 * staging it is the same host; anywhere else (desktop shell, local dev) those
 * pages are not served, so the visitor goes to the live site.
 */
export function contentPageUrl(
  hostname: string,
  pathname: string,
  search = '',
): string {
  const sameHost =
    hostname === 'hummytummy.com' || hostname.endsWith('.hummytummy.com');
  return `${sameHost ? '' : 'https://hummytummy.com'}/tr${pathname}${search}`;
}
