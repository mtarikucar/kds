import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, fb?: unknown) => (typeof fb === 'string' ? fb : k) }),
}));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n}`,
}));
vi.mock('../../features/pos/posApi', () => ({
  useGetPosSettings: () => ({ data: { showProductImages: false } }),
}));

const products = [
  // Untracked product: the API sends the Decimal column as the string "0".
  { id: 'p-free', name: 'Ayran', price: 35, categoryId: 'c1', isAvailable: true, stockTracked: false, currentStock: '0' },
  { id: 'p-low', name: 'Künefe', price: 120, categoryId: 'c1', isAvailable: true, stockTracked: true, currentStock: '3' },
  { id: 'p-out', name: 'Baklava', price: 110, categoryId: 'c1', isAvailable: true, stockTracked: true, currentStock: '0' },
];
vi.mock('../../features/menu/menuApi', () => ({
  useCategories: () => ({ data: [{ id: 'c1', name: 'Tatlılar' }], isLoading: false }),
  useProducts: () => ({ data: products, isLoading: false }),
}));

import MenuPanel from './MenuPanel';

describe('MenuPanel', () => {
  it('shows a count only for stock-tracked products', () => {
    render(<MenuPanel onAddItem={vi.fn()} />);
    expect(screen.getByTestId('low-stock')).toHaveTextContent('screen.stockLeft');
    expect(screen.getByTestId('sold-out')).toHaveTextContent('outOfStock');
    const tile = (name: string) => screen.getByText(name).closest('button')!;
    // The untracked product never gets an out-of-stock or "0" badge.
    expect(tile('Ayran')).toHaveTextContent('Ayran₺35');
    expect(tile('Ayran')).toBeEnabled();
    expect(tile('Baklava')).toBeDisabled();
  });

  it('adds with one tap and finds products without Turkish letters', () => {
    const onAddItem = vi.fn();
    render(<MenuPanel onAddItem={onAddItem} newQuantities={{ 'p-low': 2 }} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'kunefe' } });
    const tiles = screen.getAllByTestId('product-tile');
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toHaveTextContent('2');
    fireEvent.click(tiles[0]);
    expect(onAddItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-low' }));
  });
});
