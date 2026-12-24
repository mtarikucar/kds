/**
 * The two looks of the product. Every colour, corner, shadow and typeface in
 * tailwind.config.js reads a CSS variable, and these are the values.
 *
 * `panel` is what the restaurant's people work in all day: light stone, white
 * sheets, one dark green, no ornament, so that the live venue is the only
 * thing on the page that asks to be looked at (chosen by the owner 2026-12-24).
 *
 * `site` is what guests and visitors see (home page, sign-in, the guest menu):
 * the brand's own warm orange. lib/look.ts decides which one a page gets.
 */
const scale = (...hex) =>
  Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((step, i) => [step, hex[i]]));

const panel = {
  colors: {
    // Every neutral: stone with a drop of green.
    ink: scale('#f4f6f2', '#ebeee8', '#dfe3dc', '#c6cdc4', '#88938b', '#5f6b63', '#4c5850', '#3a453e', '#2b352f', '#1f2923', '#121a15'),
    // The one colour that says "press me".
    primary: scale('#eff5f0', '#dde9df', '#bcd3c1', '#8fb39a', '#5e8c6d', '#3f7251', '#2d5a3f', '#234832', '#1d3a29', '#182f22', '#0d1c14'),
    // A table with guests, the second hue of a chart.
    clay: scale('#faf4ee', '#f3e5d8', '#e6cbb3', '#d6a983', '#c48657', '#af6b3a', '#96572b', '#7a4623', '#63391e', '#51301b', '#2c180c'),
    // Information, a guest calling.
    petrol: scale('#eff6f6', '#d8e8e8', '#b2d0d1', '#80b0b2', '#4a8b8e', '#2a7579', '#17686c', '#135357', '#114347', '#0f373a', '#071e20'),
    // The bill has been asked for.
    cherry: scale('#fbf2f5', '#f5dfe7', '#eabfce', '#da92ac', '#c65e84', '#bb3b6b', '#b3265c', '#911d4a', '#77193d', '#631834', '#3a0a1c'),
    // Something waits for a yes.
    sun: scale('#fbf7ec', '#f5ebcf', '#ecd9a6', '#e3c57c', '#cf9f45', '#b27a1c', '#93600f', '#754c0e', '#5f3e10', '#4f3411', '#2c1b06'),
    // Free, paid, up.
    leaf: scale('#eff6f0', '#dcebdf', '#bbd8c1', '#8dbb98', '#58976a', '#3b7f50', '#2c6a40', '#245535', '#1f452c', '#1a3925', '#0c1f13'),
    // Broken, deleted, late.
    brick: scale('#fbf2f0', '#f6e1dd', '#edc4bd', '#dd9a8f', '#cb6b5d', '#bb4a3b', '#a8382a', '#8a2d22', '#72271f', '#60241d', '#350f0b'),
  },
  roles: {
    background: '84 14% 93%', secondary: '100 12% 92%', input: '94 11% 82%', border: '94 11% 87%',
    foreground: '144 14% 14%', 'muted-foreground': '140 6% 40%', primary: '144 33% 26%', 'primary-hover': '144 35% 21%',
    destructive: '7 60% 41%', success: '139 41% 29%', warning: '43 65% 69%',
  },
  radius: { sm: '6px', DEFAULT: '8px', md: '8px', lg: '10px', xl: '10px', '2xl': '12px', '3xl': '14px', btn: '10px', chip: '6px' },
  // Sheets lie flat. Only what floats over something else has a shadow.
  shadow: {
    xs: '0 0 0 1px #1f29230f', sm: '0 0 0 1px #1f29230f', DEFAULT: '0 0 0 1px #1f292324', md: '0 0 0 1px #1f292324',
    lg: '0 0 0 1px #1f29230f, 0 10px 30px -14px #1f292373', xl: '0 0 0 1px #1f29230f, 0 14px 40px -18px #1f292380',
    '2xl': '0 24px 60px -20px #1f292380', card: '0 0 #0000',
  },
  font: { sans: 'Onest, Inter, system-ui, -apple-system, sans-serif', heading: 'Onest, Inter, system-ui, sans-serif' },
  // Size and place make a title, not weight.
  weight: { bold: '600', extrabold: '600' },
};

const site = {
  colors: {
    ink: scale('#faf6f4', '#f3ece9', '#e6dcd7', '#d2c4be', '#8f7c84', '#6b5561', '#5a4551', '#45303d', '#371f30', '#2c1226', '#1c0a18'),
    primary: scale('#fff4ec', '#ffe6d3', '#ffd0ae', '#ffb07a', '#f9853f', '#e2571a', '#d4490a', '#b53c05', '#8f3009', '#73290d', '#3e1204'),
    clay: scale('#fff4ec', '#ffe6d3', '#ffd0ae', '#ffb07a', '#f9853f', '#e2571a', '#d4490a', '#b53c05', '#8f3009', '#73290d', '#3e1204'),
    petrol: scale('#eef8f8', '#d6eeee', '#aedcdc', '#7ac3c3', '#3fa3a3', '#178888', '#0f7c7c', '#0c6464', '#0c5458', '#0b4347', '#062a2d'),
    cherry: scale('#fdf1f6', '#fbdfea', '#f6bfd5', '#ee92b6', '#df5a8e', '#cb3270', '#b81f5b', '#981649', '#7d153e', '#691636', '#3f0a1f'),
    sun: scale('#fff9e5', '#ffedb3', '#ffe085', '#ffd23f', '#fbbf1e', '#e9a30b', '#b97706', '#8f5906', '#74480c', '#613c0f', '#381f04'),
    leaf: scale('#effaf4', '#d7f2e3', '#b0e4c9', '#7acca6', '#3fae80', '#1c9266', '#0f7c57', '#0b6b52', '#0a5543', '#094638', '#04271f'),
    brick: scale('#fff1f0', '#ffe0dd', '#ffc6c1', '#ff9d95', '#f7675c', '#de3b30', '#c42a20', '#a3211a', '#871f19', '#70201b', '#3d0c09'),
  },
  roles: {
    background: '18 27% 90%', secondary: '18 29% 93%', input: '20 23% 87%', border: '20 23% 87%',
    foreground: '314 42% 12%', 'muted-foreground': '327 11% 38%', primary: '19 91% 44%', 'primary-hover': '18 93% 39%',
    destructive: '4 72% 45%', success: '160 78% 27%', warning: '46 100% 62%',
  },
  radius: { sm: '0.5rem', DEFAULT: '0.625rem', md: '0.75rem', lg: '0.875rem', xl: '1.25rem', '2xl': '1.75rem', '3xl': '2rem', btn: '9999px', chip: '9999px' },
  shadow: {
    xs: '0 1px 1px #5a2f3a14', sm: '0 1px 1px #5a2f3a14, 0 4px 10px -6px #5a2f3a33',
    DEFAULT: '0 1px 1px #5a2f3a14, 0 6px 14px -6px #5a2f3a40', md: '0 1px 1px #5a2f3a14, 0 8px 18px -8px #5a2f3a4d',
    lg: '0 1px 1px #5a2f3a14, 0 6px 14px -6px #5a2f3a30, 0 26px 44px -22px #5a2f3a66',
    xl: '0 2px 2px #5a2f3a14, 0 12px 24px -10px #5a2f3a40, 0 34px 56px -24px #5a2f3a80',
    '2xl': '0 2px 2px #5a2f3a1a, 0 40px 80px -24px #2c122680',
    card: '0 1px 1px #5a2f3a14, 0 6px 14px -6px #5a2f3a30, 0 26px 44px -22px #5a2f3a66',
  },
  font: { sans: 'Inter, system-ui, -apple-system, sans-serif', heading: 'Gabarito, Inter, system-ui, sans-serif' },
  weight: { bold: '700', extrabold: '800' },
};

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
const each = (group, prefix, to = (v) => v) =>
  Object.entries(group).map(([k, v]) => [`--${prefix}-${k.toLowerCase()}`, to(v)]);

/** The variables of one look, for `addBase`. */
const variables = (look) =>
  Object.fromEntries([
    ...Object.entries(look.colors).flatMap(([name, steps]) => each(steps, name, channels)),
    ...Object.entries(look.roles).map(([k, v]) => [`--${k}`, v]),
    ...each(look.radius, 'r'),
    ...each(look.shadow, 'shadow'),
    ...each(look.font, 'font'),
    ...each(look.weight, 'weight'),
  ]);

export const looks = { ':root': variables(panel), '[data-look="site"]': variables(site) };

/** One colour scale, following the look of the page. */
export const color = (name) =>
  Object.fromEntries(Object.keys(panel.colors[name]).map((step) => [step, `rgb(var(--${name}-${step}) / <alpha-value>)`]));

const refs = (group, prefix) =>
  Object.fromEntries(Object.keys(group).map((k) => [k, `var(--${prefix}-${k.toLowerCase()})`]));
export const radius = refs(panel.radius, 'r');
export const shadow = refs(panel.shadow, 'shadow');
export const weight = refs(panel.weight, 'weight');
