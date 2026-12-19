import { describe, expect, it } from 'vitest';
import { baseLang, localizeItem, localizeMenu } from './menuTranslations';

describe('menu translations', () => {
  const soup = {
    name: 'Mercimek çorbası',
    description: 'Günlük',
    translations: { en: { name: 'Lentil soup', description: 'Daily' }, ru: { name: 'Чечевичный суп' } },
  };

  it('uses the base language code', () => {
    expect(baseLang('en-US')).toBe('en');
    expect(baseLang('tr')).toBe('tr');
  });

  it('picks the translation for the language', () => {
    expect(localizeItem(soup, 'en-GB').name).toBe('Lentil soup');
    expect(localizeItem(soup, 'en').description).toBe('Daily');
  });

  it('falls back to the original text per field', () => {
    const ru = localizeItem(soup, 'ru');
    expect(ru.name).toBe('Чечевичный суп');
    expect(ru.description).toBe('Günlük');
    expect(localizeItem(soup, 'ar')).toBe(soup);
    expect(localizeItem({ name: 'Çay' }, 'en').name).toBe('Çay');
  });

  it('localises categories and products of a menu', () => {
    const menu = {
      tenant: { id: 't' },
      categories: [
        { name: 'Çorbalar', translations: { en: { name: 'Soups' } }, products: [soup] },
      ],
    };
    const out = localizeMenu(menu, 'en');
    expect(out.categories[0].name).toBe('Soups');
    expect(out.categories[0].products[0].name).toBe('Lentil soup');
    expect(out.tenant).toBe(menu.tenant);
  });
});
