import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { detectSubdomain } from '../utils/subdomain';

/** Pages for guests and visitors. Everything else is the restaurant's own panel. */
const SITE =
  /^\/(|(fiyatlandirma|ozellikler|cozumler|entegrasyonlar|kurumsal|login|register|demo|forgot-password|reset-password|verify-email|terms|privacy|legal|kiosk|qr-menu|menu-board|reserve)(\/.*)?)$/;

export const isSitePage = (pathname: string) => SITE.test(pathname) || detectSubdomain().isSubdomainAccess;

/** Gives the document the look of the open page (values in tailwind.looks.js). */
export function usePageLook() {
  const site = isSitePage(useLocation().pathname);
  useLayoutEffect(() => {
    if (site) document.documentElement.dataset.look = 'site';
    else delete document.documentElement.dataset.look;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', site ? '#f97316' : '#ffffff');
  }, [site]);
}
