import { describe, expect, it } from 'vitest';
import { imageUrl, paginate } from './MenuBoardPage';

const p = (id: string, extra: object = {}) => ({ id, name: id, price: 10, ...extra });

describe('paginate', () => {
  it('splits long categories into screen pages and skips empty or sold-out ones', () => {
    const pages = paginate(
      [
        { id: 'a', name: 'Burger', products: Array.from({ length: 10 }, (_, i) => p(`b${i}`)) },
        { id: 'b', name: 'Boş', products: [] },
        { id: 'c', name: 'Tükenen', products: [p('x', { isAvailable: false })] },
        { id: 'd', name: 'İçecek', products: [p('d1')] },
      ],
      8,
    );
    expect(pages.map((pg) => [pg.category.id, pg.products.length, pg.part, pg.parts])).toEqual([
      ['a', 8, 1, 2],
      ['a', 2, 2, 2],
      ['d', 1, 1, 1],
    ]);
  });
});

describe('imageUrl', () => {
  it('keeps absolute URLs and resolves relative upload paths against the API host', () => {
    expect(imageUrl(p('a', { image: 'https://cdn.x/y.jpg' }))).toBe('https://cdn.x/y.jpg');
    expect(imageUrl(p('a', { images: [{ url: '/uploads/a.jpg' }] }))).toMatch(/\/uploads\/a\.jpg$/);
    expect(imageUrl(p('a'))).toBeNull();
  });
});
