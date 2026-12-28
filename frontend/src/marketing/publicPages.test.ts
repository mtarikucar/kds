import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_PAGES } from './publicPages';

const nginx = readFileSync(resolve(__dirname, '../../nginx.conf'), 'utf8');

/** What nginx answers for an address of our own site, read from its maps. */
function finishedFile(path: string): string | undefined {
  const line = nginx.split('\n').find((l) => l.trim().startsWith(`"1:${path}"`));
  return line?.trim().split(/\s+/)[1]?.replace(/;$/, '');
}

function robotsTag(address: string): string {
  const map = nginx.slice(nginx.indexOf('map "$host:$asked_path" $robots_tag'));
  const rules = [...map.slice(0, map.indexOf('\n}')).matchAll(/"~([^"]+)"\s+"([^"]*)";/g)];
  return rules.find(([, pattern]) => new RegExp(pattern).test(address))?.[2] ?? '';
}

describe('public pages', () => {
  it.each(PUBLIC_PAGES)('$path is served as its finished file and may be indexed', (page) => {
    expect(finishedFile(page.path)).toBe(`/prerender/${page.file}`);
    expect(robotsTag(`hummytummy.com:${page.path}`)).toBe('');
  });

  it('gives each page a title and description of its own', () => {
    expect(new Set(PUBLIC_PAGES.map((p) => p.title)).size).toBe(PUBLIC_PAGES.length);
    expect(new Set(PUBLIC_PAGES.map((p) => p.description)).size).toBe(PUBLIC_PAGES.length);
  });

  it.each(['/login', '/register', '/kds', '/admin/store', '/no-such-page'])(
    'keeps %s out of search results',
    (path) => {
      expect(robotsTag(`hummytummy.com:${path}`)).toBe('noindex');
    },
  );

  it("leaves guest pages and restaurants' own addresses alone", () => {
    expect(robotsTag('hummytummy.com:/qr-menu/abc')).toBe('');
    expect(robotsTag('demo.hummytummy.com:/anything')).toBe('');
    expect(robotsTag('menu.example.com:/')).toBe('');
  });

  it('sends a content address without a language to its Turkish page', () => {
    const pattern = nginx.match(/location ~ (\S+store\S+) \{\s*if \(\$content_pages = 0\)/)?.[1];
    const moved = new RegExp(pattern ?? '(?!)');
    const guides = readFileSync(
      resolve(__dirname, '../../../landing/src/content/guide-index.ts'),
      'utf8',
    );
    const slugs = [...guides.matchAll(/slug: '([^']+)'/g)].map((m) => `/${m[1]}`);
    expect(slugs.length).toBeGreaterThan(5);
    for (const path of [...slugs, '/rehber', '/qr-menu', '/bulut-mutfak', '/contact', '/store', '/store/HW-KDS-001']) {
      expect(path).toMatch(moved);
    }
    for (const path of ['/qr-menu/abc', '/qr-menu/abc/cart', '/', '/login', '/fiyatlandirma']) {
      expect(path).not.toMatch(moved);
    }
  });
});
