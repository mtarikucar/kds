import type { PricingProduct } from '../features/licensing/licensingApi';

/**
 * The finished HTML the server sent for a public page (scripts/prerender.mjs),
 * read before React empties #root. App shows it again while the page's own
 * code loads, so the visitor never sees the page blink to white and back.
 */
const root = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('#root[data-finished]');
const page = root ? { path: window.location.pathname, html: root.innerHTML } : null;

/** The price list the page was written with, or nothing. The app still asks for the current one. */
export function finishedProducts(): PricingProduct[] | undefined {
  const data = document.getElementById('finished-products')?.textContent;
  return data ? JSON.parse(data) : undefined;
}

/** Lets React draw freely again; see the signed-in rule in scripts/prerender.mjs. */
export const releaseFirstPaint = () => root?.removeAttribute('data-finished');

export function FirstPaint() {
  if (!page || page.path !== window.location.pathname) return null;
  return <div dangerouslySetInnerHTML={{ __html: page.html }} />;
}
