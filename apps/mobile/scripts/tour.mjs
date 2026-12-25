/**
 * For taking pictures of a built app: puts a small guide into its index.html
 * that opens the example restaurant and then one page after the other.
 *
 *   node scripts/tour.mjs <folder with index.html> /pos /kitchen
 *
 * Only for a copy that is thrown away afterwards. Each page stays STEP ms.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, ...pages] = process.argv.slice(2);
const FIRST = Number(process.env.TOUR_FIRST || 45_000);
const STEP = Number(process.env.TOUR_STEP || 12_000);

const guide = `<script>
if (location.pathname === '/') history.replaceState(null, '', '/demo');
${JSON.stringify(pages)}.forEach(function (page, i) {
  setTimeout(function () {
    history.pushState(null, '', page);
    dispatchEvent(new PopStateEvent('popstate'));
  }, ${FIRST} + i * ${STEP});
});
</script>`;

const file = join(folder, 'index.html');
writeFileSync(file, readFileSync(file, 'utf8').replace('<head>', `<head>${guide}`));
