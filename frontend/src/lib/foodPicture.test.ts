import { describe, expect, it } from 'vitest';
import { foodPicture } from './foodPicture';

describe('foodPicture', () => {
  it.each([
    ['Mercimek Çorbası', 'mercimek'],
    ['ADANA KEBAP', 'adana'],
    ['Izgara Köfte', 'kofte'],
    ['Karışık Izgara', 'karisik'],
    ['Tavuk Şiş', 'tavuk'],
    ['Kaşarlı Pide', 'kasarli'],
    ['Kıymalı Pide', 'kiymali'],
    ['Karışık Pide', 'kiymali'],
    ['Türk Kahvesi', 'kahve'],
    ['ŞALGAM', 'salgam'],
    ['Sigara Böreği', 'borek'],
  ])('%s', (name, picture) => {
    expect(foodPicture(name)).toContain(picture);
  });

  it.each(['Tavuk Çorbası', 'Çiğ Köfte', 'Adana Dürüm', 'Tavuk Burger', 'Ispanaklı Pide', 'Mercimek Köftesi', 'Tavuk Sote', 'Limonata'])(
    'shows nothing rather than another dish: %s',
    (name) => {
      expect(foodPicture(name)).toBeNull();
    },
  );
});
