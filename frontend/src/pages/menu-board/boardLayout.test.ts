import { describe, expect, it } from 'vitest';
import type { Product } from '../../types';
import { boardUnit, boardUrl, cardGrid, listGrid, paginate } from './boardLayout';

const p = (id: string, extra: object = {}) => ({ id, name: id, price: 10, ...extra }) as unknown as Product;
const cat = (id: string, products: Product[]) => ({ id, name: id, products }) as never;
const many = (n: number, extra: object = {}) => Array.from({ length: n }, (_, i) => p(`p${i}`, extra));
const tv = { portrait: false, showImages: true };

describe('paginate', () => {
  it('splits long categories and skips empty or sold-out ones', () => {
    const pages = paginate(
      [
        cat('burger', many(10, { image: '/b.jpg' })),
        cat('bos', []),
        cat('tukenen', [p('x', { isAvailable: false })]),
        cat('icecek', [p('d1')]),
      ],
      tv,
    );
    expect(pages.map((g) => [g.category.id, g.products.length, g.part, g.parts, g.photos])).toEqual([
      ['burger', 8, 1, 2, true],
      ['burger', 2, 2, 2, true],
      ['icecek', 1, 1, 1, false],
    ]);
  });

  it('writes a price list instead of empty photo frames', () => {
    const photos = (products: Product[], extra = {}) =>
      paginate([cat('c', products)], { ...tv, ...extra })[0].photos;
    expect(photos([p('a'), p('b'), p('c', { image: '/c.jpg' })])).toBe(false);
    expect(photos([p('a', { image: '/a.jpg' }), p('b')])).toBe(true);
    expect(photos([p('a', { image: '/a.jpg' })], { showImages: false })).toBe(false);
    expect(photos([p('a', { image: '/a.jpg' })], { broken: new Set(['/a.jpg']) })).toBe(false);
  });
});

describe('grids', () => {
  it.each([true, false])('always has a cell for every dish (portrait %s)', (portrait) => {
    for (let n = 1; n <= 8; n++) {
      const g = cardGrid(n, portrait);
      expect(g.cols * g.rows).toBeGreaterThanOrEqual(n);
    }
    for (let n = 1; n <= 14; n++) {
      const g = listGrid(n, portrait);
      expect(g.cols * g.rows).toBeGreaterThanOrEqual(n);
    }
  });

  it('scales with the short side so a phone preview fits too', () => {
    expect(boardUnit(1920, 1080)).toBeCloseTo(19.2);
    expect(boardUnit(1080, 1920)).toBeCloseTo(19.2);
    expect(boardUnit(390, 700)).toBeLessThan(7.01);
  });
});

describe('boardUrl', () => {
  it('writes only what differs from the default', () => {
    const base = { light: false, images: true, seconds: 12, categories: [] };
    expect(boardUrl('https://x', 't1', base)).toBe('https://x/menu-board/t1');
    expect(
      boardUrl('https://x', 't1', { light: true, images: false, seconds: 20, categories: ['a', 'b'] }),
    ).toBe('https://x/menu-board/t1?theme=light&images=0&seconds=20&categories=a,b');
  });
});
