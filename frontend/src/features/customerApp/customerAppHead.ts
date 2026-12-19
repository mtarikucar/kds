import { useEffect, useState } from 'react';
import { API_URL } from '../../lib/env';

export interface CustomerAppInfo {
  enabled: true;
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  version: string;
}

export const appIconUrl = (tenantId: string, size: number, version: string) =>
  `${API_URL}/customer-public/app/${tenantId}/icon-${size}.png?v=${version}`;

export const appManifestUrl = (tenantId: string, origin: string) =>
  `${API_URL}/customer-public/app/${tenantId}/manifest.webmanifest?origin=${encodeURIComponent(origin)}`;

const infoCache = new Map<string, Promise<CustomerAppInfo | null>>();

/** One request per restaurant per page load (layout + banner share it). */
export function fetchCustomerApp(tenantId: string): Promise<CustomerAppInfo | null> {
  let p = infoCache.get(tenantId);
  if (!p) {
    p = fetch(`${API_URL}/customer-public/app/${tenantId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.enabled ? (d as CustomerAppInfo) : null))
      .catch(() => null);
    infoCache.set(tenantId, p);
  }
  return p;
}

/** Point a <head> tag at a new value; returns a function that restores it. */
function swap(selector: string, create: () => HTMLElement, attr: string, value: string) {
  let el = document.head.querySelector<HTMLElement>(selector);
  const created = !el;
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  const prev = el.getAttribute(attr);
  el.setAttribute(attr, value);
  return () => {
    if (created) el?.remove();
    else if (prev !== null) el?.setAttribute(attr, prev);
  };
}

const link = (rel: string) => () => {
  const l = document.createElement('link');
  l.rel = rel;
  return l;
};
const meta = (name: string) => () => {
  const m = document.createElement('meta');
  m.name = name;
  return m;
};

/**
 * On the QR menu of a restaurant that published its own app, swap the
 * staff (POS) manifest for the restaurant's: its name, icon and colours go
 * on the guest's home screen. Restored when the guest leaves the menu.
 */
export function useCustomerAppInfo(tenantId: string | undefined): CustomerAppInfo | null {
  const [info, setInfo] = useState<CustomerAppInfo | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    void fetchCustomerApp(tenantId).then((d) => alive && setInfo(d));
    return () => {
      alive = false;
    };
  }, [tenantId]);
  return info;
}

export function useCustomerAppHead(tenantId: string | undefined): CustomerAppInfo | null {
  const [info, setInfo] = useState<CustomerAppInfo | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    fetchCustomerApp(tenantId)
      .then((d) => alive && setInfo(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId || !info) return;
    const restores = [
      swap('link[rel="manifest"]', link('manifest'), 'href', appManifestUrl(tenantId, window.location.origin)),
      swap('link[rel="apple-touch-icon"]', link('apple-touch-icon'), 'href', appIconUrl(tenantId, 180, info.version)),
      swap('meta[name="theme-color"]', meta('theme-color'), 'content', info.themeColor),
      swap('meta[name="apple-mobile-web-app-title"]', meta('apple-mobile-web-app-title'), 'content', info.shortName),
    ];
    return () => restores.reverse().forEach((r) => r());
  }, [tenantId, info]);

  return info;
}
