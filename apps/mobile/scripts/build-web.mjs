/**
 * The panel, built for the phone app into www/.
 *
 * The same frontend/ the website is made of, minus what only a website needs:
 * the finished public pages, search-engine data and the pictures of those pages.
 *
 * APP_API=http://10.0.2.2:50080 builds one that talks to a server on this computer.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url));
const frontend = join(app, '../../frontend');
const out = join(app, 'www');
const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
const server = process.env.APP_API || 'https://hummytummy.com';

execFileSync(process.execPath, [join(frontend, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir'], {
  cwd: frontend,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    VITE_API_URL: `${server}/api`,
    VITE_API_BASE_URL: server,
    VITE_SOCKET_URL: server,
    VITE_WS_URL: server.replace(/^http/, 'ws'),
    // Signing in with Google does not work inside an app's own web view.
    VITE_GOOGLE_CLIENT_ID: '',
    VITE_APP_VERSION: `mobile-${process.env.APP_VERSION || version}`,
    VITE_SENTRY_ENVIRONMENT: 'mobile',
  },
});

const page = join(out, 'index.html');
const html = readFileSync(page, 'utf8')
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
  .replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>/g, '')
  // Without a connection the panel must open all the same, in the phone's own letters.
  .replace(/(<link href="https:\/\/fonts[^>]*rel="stylesheet")>/, '$1 media="print" onload="this.media=\'all\'">')
  // The start picture is on the screen until the panel is; nothing may flash in between.
  .replace(/<div id="root">[\s\S]*?<\/div>\s*(?=<script>)/, '<div id="root"></div>\n    ');
if (!html.includes('<div id="root"></div>')) throw new Error('index.html changed: its start page is still inside');
writeFileSync(page, html);

const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
for (const file of files(out)) if (file.endsWith('.map')) rmSync(file);

// Everything in frontend/public comes along; keep what the code asks for.
const code = files(join(out, 'assets'))
  .filter((file) => /\.(js|css)$/.test(file))
  .map((file) => readFileSync(file, 'utf8'))
  .concat(html)
  .join('\n');
for (const name of readdirSync(join(frontend, 'public'))) {
  if (!code.includes(`/${name}`)) rmSync(join(out, name), { recursive: true, force: true });
}

// The browser inside an older phone. Our build turns new syntax into old, but not
// new functions: fill them in frontend/src/lib/native/webGaps.ts, then drop them here.
// The last one stops the whole app from starting on iOS 16.0 to 16.3.
const tooNew = {
  'Array.findLast': /\.findLast(Index)?\(/,
  'Array.toSorted and the like': /\.(toSorted|toReversed|toSpliced)\(/,
  'groupBy': /\b(Object|Map)\.groupBy\b/,
  'Promise.withResolvers': /\bPromise\.withResolvers\b/,
  'Array.fromAsync': /\bArray\.fromAsync\b/,
  'AbortSignal.timeout': /\bAbortSignal\.timeout\(/,
  'a look-behind in a regular expression': /\(\?<[=!]/,
};
const found = files(join(out, 'assets'))
  .filter((file) => file.endsWith('.js'))
  .flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return Object.keys(tooNew)
      .filter((name) => tooNew[name].test(text))
      .map((name) => `${relative(out, file)}: ${name}`);
  });
if (found.length) throw new Error(`Older phones do not have these:\n${found.join('\n')}`);

// What a phone shows whose browser is older than android.minWebViewVersion.
copyFileSync(join(app, 'scripts/too-old.html'), join(out, 'too-old.html'));

const size = files(out).reduce((sum, file) => sum + statSync(file).size, 0);
console.log(`${relative(process.cwd(), out) || out}: ${(size / 1024 / 1024).toFixed(1)} MB`);
