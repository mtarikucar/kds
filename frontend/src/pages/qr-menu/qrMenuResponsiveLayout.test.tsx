import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Product } from '../../types';
import ProductCard, { type CardLayout } from '../../components/qr-menu/ProductCard';
import BottomSheet from '../../components/qr-menu/BottomSheet';
import CartContent from '../../components/qr-menu/CartContent';
import QuantityStepper from '../../components/qr-menu/QuantityStepper';
import { gridColumnsClass, sectionLayout } from '../../components/qr-menu/QRMenuContent';
import { useCartStore } from '../../store/cartStore';

/**
 * Layout rules of the guest menu. jsdom lays nothing out, so each test reads a
 * class or a structure our own code chose. The pixels behind these rules were
 * measured in Chromium at 320 and 390px.
 */

const product = {
  id: 'p-1',
  name: 'Türk Kahvaltısı Set',
  description: 'Tam dolu sini',
  price: 50000,
  isAvailable: true,
  images: [],
} as unknown as Product;

const card = (layout: CardLayout, over: Partial<Parameters<typeof ProductCard>[0]> = {}) => {
  const onAdd = vi.fn();
  const onOpen = vi.fn();
  const view = render(
    <ProductCard
      product={product}
      layout={layout}
      currency="UZS"
      showImages
      showDescription
      showPrices
      orderable
      inCart={0}
      onAdd={onAdd}
      onOpen={onOpen}
      {...over}
    />,
  );
  return { ...view, onAdd, onOpen };
};

const addButton = () => screen.getByRole('button', { name: /^Add/ });
const openButton = () => screen.getByRole('button', { name: new RegExp(`^(?!Add).*${product.name}`) });

describe('ProductCard', () => {
  it.each(['LIST', 'GRID', 'COMPACT'] as const)(
    '%s: nothing is positioned over the text, and + never opens the dish',
    (layout) => {
      const { onAdd, onOpen } = card(layout);
      // The old round button and price badge were `absolute` and covered the copy.
      expect(addButton().className).not.toMatch(/(^|\s)absolute/);
      expect(addButton().className).toMatch(/h-11|h-\[2\.875rem\]/);
      fireEvent.click(addButton());
      expect(onAdd).toHaveBeenCalledTimes(1);
      expect(onOpen).not.toHaveBeenCalled();
      fireEvent.click(openButton());
      expect(onOpen).toHaveBeenCalledTimes(1);
    },
  );

  it('offers no + where the phone cannot order the dish', () => {
    card('LIST', { orderable: false });
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
  });

  it('keeps an empty photo frame off the list', () => {
    const { container } = card('LIST');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[class*="aspect-"]')).toBeNull();
  });
});

it('QuantityStepper: both buttons are 44px', () => {
  render(<QuantityStepper quantity={2} onChange={() => {}} name="x" />);
  for (const b of screen.getAllByRole('button')) {
    expect(b.className).toContain('h-11');
    expect(b.className).toContain('w-11');
  }
});

describe('CartContent', () => {
  it('keeps the total in the page flow, so it never covers the last dish or the note', () => {
    useCartStore.setState({
      items: [{ id: 'i', product, quantity: 1, modifiers: [], itemTotal: 50000 }],
    });
    render(
      <CartContent
        enableCustomerOrdering
        currency="UZS"
        onSubmitOrder={() => {}}
        onBrowseMenu={() => {}}
        isSubmitting={false}
        specialNotes=""
        onSpecialNotesChange={() => {}}
      />,
    );
    const summary = screen.getByTestId('cart-summary');
    expect(summary.className).toContain('sticky');
    expect(summary.className).not.toContain('fixed');
    // The whole name, wrapped: a cut-off name is not a check of the order.
    expect(screen.getByText(product.name).className).not.toMatch(/truncate|line-clamp/);
    useCartStore.setState({ items: [] });
  });
});

describe('BottomSheet', () => {
  it('is capped and centred on wide screens', () => {
    render(
      <BottomSheet isOpen onClose={() => {}} label="x">
        <p />
      </BottomSheet>,
    );
    expect(screen.getByRole('dialog').className).toContain('sm:max-w-lg');
    expect(screen.getByRole('dialog').className).toContain('sm:rounded-3xl');
  });

  it('closes on Escape, on the backdrop and on the phone back button', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet isOpen onClose={onClose} label="x">
        <p />
      </BottomSheet>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('sheet-backdrop'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

describe('sections', () => {
  it('treats itemsPerRow as the narrowest column count, never as a cap', () => {
    expect(gridColumnsClass(2)).toContain('grid-cols-2');
    expect(gridColumnsClass(2)).toContain('sm:grid-cols-3');
    expect(gridColumnsClass(1)).toContain('grid-cols-1');
    // Three do not fit a phone with readable text.
    expect(gridColumnsClass(3)).toMatch(/(^|\s)grid-cols-2/);
    expect(gridColumnsClass(3)).toContain('sm:grid-cols-3');
  });

  it('falls back to a list where a photo grid would be empty tiles', () => {
    const settings = { layoutStyle: 'GRID' as const, showImages: true };
    expect(sectionLayout([product], settings)).toBe('LIST');
    expect(sectionLayout([{ ...product, image: '/a.jpg' }], settings)).toBe('GRID');
  });
});
