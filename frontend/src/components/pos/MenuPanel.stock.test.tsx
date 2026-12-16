import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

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

describe('MenuPanel stock badge', () => {
  it('shows a count only for stock-tracked products', () => {
    const { container } = render(<MenuPanel onAddItem={vi.fn()} />);
    // One amber badge (Künefe: 3 left) and one red one (Baklava: none left);
    // the untracked Ayran gets no badge at all.
    expect(container.querySelectorAll('.bg-amber-500')).toHaveLength(1);
    expect(container.querySelectorAll('.bg-red-500')).toHaveLength(1);
    // Low stock on a tracked product shows its count.
    expect(screen.getByText('3')).toBeInTheDocument();
    // Out of stock on a tracked product says so.
    expect(screen.getAllByText('outOfStock').length).toBeGreaterThan(0);
    // The untracked product never gets an out-of-stock or "0" badge.
    const ayran = screen.getByText('Ayran').closest('div[class*="rounded"]') as HTMLElement;
    expect(ayran.textContent).not.toMatch(/outOfStock/);
  });
});
