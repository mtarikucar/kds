import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18next from 'i18next';
import LanguageSheet from './LanguageSheet';
import CartContent from './CartContent';

import enCommon from '../../i18n/locales/en/common.json';
import trCommon from '../../i18n/locales/tr/common.json';
import ruCommon from '../../i18n/locales/ru/common.json';
import uzCommon from '../../i18n/locales/uz/common.json';
import arCommon from '../../i18n/locales/ar/common.json';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let cartItems: unknown[] = [];
vi.mock('../../store/cartStore', () => ({
  useCartStore: () => ({
    items: cartItems,
    updateItemQuantity: vi.fn(),
    removeItem: vi.fn(),
    reorderItems: vi.fn(),
    getSubtotal: () => 0,
    getTotal: () => 0,
    sessionId: 'sess-1',
  }),
}));

const BUNDLES: Record<string, Record<string, unknown>> = {
  en: enCommon,
  tr: trCommon,
  ru: ruCommon,
  uz: uzCommon,
  ar: arCommon,
};
const LOCALES = Object.keys(BUNDLES);
for (const locale of LOCALES) i18next.addResourceBundle(locale, 'common', BUNDLES[locale]);

const lookup = (bundle: Record<string, unknown>, key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object'
          ? (node as Record<string, unknown>)[part]
          : undefined,
      bundle,
    );

afterAll(async () => {
  await i18next.changeLanguage('en');
});

beforeEach(() => {
  cartItems = [];
});

/**
 * Every string the QR drawer/cart/menu renders must exist in all five
 * locale bundles. A key that is missing from EVERY bundle survives the
 * locale-parity gate (it compares the bundles to each other), so the
 * defaultValue leaks English onto a Turkish tenant's phone — which is
 * exactly what the live pamukkale menu was doing.
 */
describe('qr-menu guest strings exist in every locale', () => {
  const KEYS = [
    'qrMenu.all',
    'qrMenu.noProducts',
    'qrMenu.noProductsDescription',
    'qrMenu.clearFilters',
    'cart.addMore',
    'cart.somethingMissing',
    'cart.undo',
    'cart.location.needed',
    'dish.allergens',
    'dish.containsAlcohol',
    'dish.containsPork',
    'dish.unknownShort',
    'qrMenu.unknownTable',
    'qrMenu.legalNotice',
    'qrMenu.loadFailed',
    'cart.empty',
    // The orders screen's own headings and the reorder button: this file's
    // sibling fix translated the drawer and the cart around them, but the
    // guest's order list itself still read English on a Turkish tenant.
    'orders.activeOrders',
    'orders.pastOrders',
    'orders.reorder',
    'qrMenu.notesPlaceholder',
    'common.delete',
    'common.language',
    'common.copyFailed',
    'loyalty.viewRewards',
  ];

  for (const locale of LOCALES) {
    it(`${locale} defines all of them`, () => {
      const missing = KEYS.filter(
        (key) => typeof lookup(BUNDLES[locale], key) !== 'string',
      );
      expect(missing).toEqual([]);
    });
  }

  it('translates them away from the English source text', () => {
    for (const key of KEYS) {
      for (const locale of ['tr', 'ru', 'uz', 'ar']) {
        expect(lookup(BUNDLES[locale], key)).not.toBe(
          lookup(BUNDLES.en, key),
        );
      }
    }
  });
});

/**
 * `items.length === 1 ? t('cart.item') : t('cart.items')` can only ever
 * produce two forms. Russian needs one/few/many and Arabic needs six, so
 * the ternary shipped "5 товар" to every Russian guest. Delegate to
 * i18next's plural resolver instead.
 */
describe('cart item count uses real plural categories', () => {
  const formsFor = async (locale: string, counts: number[]) => {
    await i18next.changeLanguage(locale);
    return counts.map((count) => i18next.t('common:cart.itemCount', { count }));
  };

  it('gives Russian three distinct forms for 1 / 2 / 5', async () => {
    const [one, few, many] = await formsFor('ru', [1, 2, 5]);
    expect(new Set([one, few, many]).size).toBe(3);
    expect(one).toBe(
      (lookup(ruCommon, 'cart.itemCount_one') as string).replace(
        '{{count}}',
        '1',
      ),
    );
    expect(many).toBe(
      (lookup(ruCommon, 'cart.itemCount_many') as string).replace(
        '{{count}}',
        '5',
      ),
    );
  });

  it('gives Arabic distinct forms for 1 / 2 / 3 / 11', async () => {
    const forms = await formsFor('ar', [1, 2, 3, 11]);
    expect(new Set(forms).size).toBe(4);
  });

  it('renders the resolved plural in the cart header', async () => {
    cartItems = [1, 2, 3, 4, 5].map((n) => ({
      id: `i${n}`,
      quantity: 1,
      modifiers: [],
      product: { id: `p${n}`, name: `Item ${n}`, price: 100 },
    }));
    await i18next.changeLanguage('ru');
    render(
      <MemoryRouter>
        <CartContent
          enableCustomerOrdering
          currency="TRY"
          onSubmitOrder={() => {}}
          onBrowseMenu={() => {}}
          isSubmitting={false}
          specialNotes=""
          onSpecialNotesChange={() => {}}
        />
      </MemoryRouter>,
    );
    const many = (lookup(ruCommon, 'cart.itemCount_many') as string).replace(
      '{{count}}',
      '5',
    );
    expect(screen.getByText(many)).toBeInTheDocument();
  });
});

describe('language picker', () => {
  it('is titled in the active locale and offers every language by its own name', async () => {
    await i18next.changeLanguage('tr');
    render(<LanguageSheet isOpen onClose={() => {}} />);
    expect(
      screen.getByRole('dialog', { name: lookup(trCommon, 'common.language') as string }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Language')).not.toBeInTheDocument();
    for (const name of ['Türkçe', 'English', 'Русский', 'العربية']) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
  });
});
