import { describe, it, expect } from 'vitest';
import { BUSINESS_TYPES, DEFAULT_TABLES, sampleMenuFor, sampleProductCount } from './sampleMenus';

describe('quick-setup sample menus', () => {
  it.each(BUSINESS_TYPES)('%s: at least 3 priced items (enough to count as "menu ready")', (type) => {
    const menu = sampleMenuFor(type, 'tr');
    const items = menu.categories.flatMap((c) => c.products);
    expect(items.length).toBe(sampleProductCount(type));
    expect(items.length).toBeGreaterThanOrEqual(3);
    for (const p of items) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.price).toBeGreaterThan(0);
    }
    expect(DEFAULT_TABLES[type]).toBeGreaterThanOrEqual(0);
  });

  it('uses Turkish names for Turkish and English names otherwise', () => {
    expect(sampleMenuFor('cafe', 'tr').categories[0].products[0].name).toBe('Çay');
    expect(sampleMenuFor('cafe', 'ru').categories[0].products[0].name).toBe('Tea');
  });
});
