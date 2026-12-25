import { publicOrigin } from '../env';

/** Better in the app the phone has for it than in a browser window. */
const OWN_APP = /^https:\/\/(wa\.me|api\.whatsapp\.com|maps\.app\.goo\.gl|(www\.)?google\.com\/maps)/;

/**
 * Where a link leads from inside the phone app: `null` for a page of the app
 * itself, otherwise the web address to open outside of it.
 */
export function outsideAddress(href: string, newWindow: boolean): string | null {
  let url: URL;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return null;
  }
  // Our own page in a "new tab" is the web version of it: a guest menu or a
  // legal text to look at, on top of the work and not instead of it.
  if (url.host === window.location.host) {
    return newWindow ? `${publicOrigin()}${url.pathname}${url.search}${url.hash}` : null;
  }
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
}

async function openOutside(address: string) {
  if (OWN_APP.test(address)) {
    // The shell hands every address that is not ours to the phone.
    window.location.href = address;
    return;
  }
  const { Browser } = await import('./plugins');
  await Browser.open({ url: address });
}

/** Links that leave the app open over it, with a way back. */
export function installLinks(): () => void {
  const onClick = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.hasAttribute('download')) return;
    const address = outsideAddress(a.href, a.target === '_blank');
    if (!address) return;
    e.preventDefault();
    e.stopPropagation();
    void openOutside(address);
  };
  document.addEventListener('click', onClick, true);

  const open = window.open;
  window.open = (url, ...rest) => {
    const address = url ? outsideAddress(String(url), true) : null;
    if (!address) return open.call(window, url, ...rest);
    void openOutside(address);
    return null;
  };
  return () => {
    document.removeEventListener('click', onClick, true);
    window.open = open;
  };
}
