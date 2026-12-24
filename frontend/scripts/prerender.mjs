#!/usr/bin/env node
/**
 * Writes the public pages of the SPA as finished HTML: dist/prerender/*.html.
 *
 * Runs after `vite build`. Without it every address answers with the same
 * empty shell, and a crawler that does not run JavaScript (ChatGPT, Claude and
 * Perplexity among them) finds no text on the homepage or the price list.
 * nginx.conf serves these files on our own hosts only; dist/index.html stays
 * the shell for the application, for restaurants' own addresses and for the
 * desktop app.
 *
 * Prices and legal documents are the live ones, the same rows checkout
 * charges: from live-data/*.json when the release job put them there (it runs
 * where Cloudflare answers 403, so it reads them on the server), otherwise
 * from the API. Without either, the pages that need them are left out and the
 * shell answers there, as it did before.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import { JSDOM } from 'jsdom';

if (process.env.TAURI_PLATFORM || process.env.TAURI_ENV_PLATFORM) {
  console.log('prerender: skipped, the desktop app opens on the sign-in page');
  process.exit(0);
}

const SITE = 'https://hummytummy.com';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const work = join(root, 'node_modules', '.prerender');
const api = (process.env.VITE_API_URL || `${SITE}/api`).replace(/\/+$/, '');

async function read(name, path) {
  const saved = join(root, 'live-data', `${name}.json`);
  try {
    if (existsSync(saved)) return JSON.parse(readFileSync(saved, 'utf8'));
    const res = await fetch(api + path, {
      headers: { accept: 'application/json', 'user-agent': 'hummytummy-build' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`prerender: ${path} not read (${err.message})`);
    return undefined;
  }
}

/* The app expects a browser at import time (language, stored session). */
const { window } = new JSDOM('<!doctype html><html lang="tr"><body></body></html>', { url: `${SITE}/` });
for (const key of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'HTMLElement', 'Element', 'Node']) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true, writable: true });
}

rmSync(work, { recursive: true, force: true });
await build({
  root,
  logLevel: 'warn',
  build: {
    ssr: 'src/prerender/entry.tsx',
    outDir: work,
    sourcemap: false,
    minify: false,
    rollupOptions: { output: { manualChunks: undefined, entryFileNames: 'entry.mjs' } },
  },
});
const { renderPages, LEGAL_KINDS } = await import(pathToFileURL(join(work, 'entry.mjs')).href);

const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const kinds = Object.values(LEGAL_KINDS);
const [pricing, ...documents] = await Promise.all([
  read('pricing', '/v1/catalog/pricing'),
  ...kinds.map((kind) => read(kind, `/legal/documents/${kind}/current?locale=tr`)),
]);
const pages = await renderPages({
  products: pricing?.products?.length ? pricing.products : undefined,
  legal: Object.fromEntries(kinds.map((kind, i) => [kind, documents[i]?.bodyMarkdown ? documents[i] : undefined])),
});

/** Pages that show prices hand them to the app, so they do not blink while it asks again. */
const priceList = pricing?.products?.length
  ? `<script type="application/json" id="finished-products">${json(pricing.products)}</script>`
  : '';

const text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const shell = readFileSync(join(dist, 'index.html'), 'utf8');

/** Replaces exactly one place in the shell, so a change there cannot pass unnoticed. */
function put(html, pattern, value) {
  if (!pattern.test(html)) throw new Error(`prerender: ${pattern} not found in dist/index.html`);
  return html.replace(pattern, () => value);
}

rmSync(join(dist, 'prerender'), { recursive: true, force: true });
mkdirSync(join(dist, 'prerender'), { recursive: true });
for (const page of pages) {
  const url = SITE + page.path;
  const products = page.path === '/' || page.path === '/fiyatlandirma' ? priceList : '';
  const title = text(page.title);
  const description = text(page.description);
  const graph = json({ '@context': 'https://schema.org', '@graph': page.structuredData });
  const head = [
    `<title>${title}</title>`,
    `<link rel="canonical" href="${url}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="HummyTummy" />',
    '<meta property="og:locale" content="tr_TR" />',
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE}/og-image.jpg" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    page.structuredData.length ? `<script type="application/ld+json">${graph}</script>` : '',
    // Someone signed in is on the way to their panel: do not flash the homepage.
    page.path === '/'
      ? `<style>.signed-in #root[data-finished]{visibility:hidden}</style><script>try{if(JSON.parse(localStorage.getItem("auth-storage")).state.isAuthenticated)document.documentElement.classList.add("signed-in")}catch(e){}</script>`
      : '',
  ].filter(Boolean).join('\n    ');

  let html = put(shell, /<html lang="tr">/, '<html lang="tr" data-look="site">');
  html = put(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${description}" />`);
  html = put(html, /<title>[^<]*<\/title>/, head);
  html = put(html, /<div id="root">[\s\S]*?<\/nav>\s*<\/div>\s*<\/div>/, `<div id="root" data-finished>${page.body}</div>${products}`);
  writeFileSync(join(dist, 'prerender', page.file), html);
  console.log(`prerender: ${page.path} (${Math.round(html.length / 1024)} KB)`);
}
rmSync(work, { recursive: true, force: true });
process.exit(0);
