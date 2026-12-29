import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';

/**
 * Browsers from before late 2022 do not know dvh and svh and drop the whole
 * line, height included. The same height in vh goes in front of it for them.
 */
const olderHeights = {
  postcssPlugin: 'older-heights',
  Declaration(decl) {
    if (!/\d[ds]vh\b/.test(decl.value)) return;
    const value = decl.value.replace(/(\d)[ds]vh\b/g, '$1vh');
    const before = decl.prev();
    if (before?.type === 'decl' && before.prop === decl.prop) return;
    decl.cloneBefore({ value });
  },
};

export default {
  plugins: [tailwindcss, autoprefixer, olderHeights],
};
