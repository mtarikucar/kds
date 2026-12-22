import { describe, expect, it } from 'vitest';
import type { CartItem, Product } from '../../types';
import { ALLERGEN_CODES, cartSuggestions, checkAvoid, DIETARY_TAGS, matchesSearch } from './dishInfo';
import trCommon from '../../i18n/locales/tr/common.json';

const dish = (over: object) => ({ id: 'x', name: 'Şiş Köfte', ...over }) as unknown as Product;

describe('checkAvoid', () => {
  it('never calls a dish safe when the restaurant has said nothing', () => {
    expect(checkAvoid(dish({}), ['NUTS'])).toBe('unknown');
    expect(checkAvoid(dish({ containsAlcohol: true }), ['NUTS'])).toBe('unknown');
    expect(checkAvoid(dish({}), ['PORK'])).toBe('unknown');
  });
  it('separates contains from safe once it has', () => {
    const p = dish({ allergens: ['MILK'], allergensReviewed: true });
    expect(checkAvoid(p, ['MILK', 'NUTS'])).toBe('contains');
    expect(checkAvoid(p, ['NUTS'])).toBe('safe');
    expect(checkAvoid(dish({ containsPork: true }), ['PORK'])).toBe('contains');
  });
});

it('finds Turkish names however they are typed', () => {
  for (const q of ['sis kofte', 'ŞİŞ', 'köfte şiş', 'SIS']) expect(matchesSearch(dish({}), q)).toBe(true);
  expect(matchesSearch(dish({}), 'pide')).toBe(false);
});

it('has a guest-facing name for every code', () => {
  for (const code of ALLERGEN_CODES) expect(trCommon.dish.allergen[code]).toBeTruthy();
  for (const tag of DIETARY_TAGS) expect(trCommon.dish.tag[tag]).toBeTruthy();
});

it('suggests only one-tap dishes from collections that are not in the cart', () => {
  const menu = [
    dish({ id: 'a' }),
    dish({ id: 'b' }),
    dish({ id: 'combo', productType: 'COMBO' }),
    dish({ id: 'kg', soldByWeight: true }),
    dish({ id: 'other' }),
  ];
  const cart = [{ product: { id: 'b' } }] as CartItem[];
  const shelf = [{ productIds: ['a', 'b', 'combo', 'kg', 'gone'] }];
  expect(cartSuggestions(menu, shelf, cart).map((p) => p.id)).toEqual(['a']);
  expect(cartSuggestions(menu, undefined, cart)).toEqual([]);
});
