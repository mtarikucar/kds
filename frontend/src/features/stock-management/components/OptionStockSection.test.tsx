import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import OptionStockSection from './OptionStockSection';

const mutate = vi.fn();
const options = [
  {
    id: 'm1',
    displayName: 'Ekstra peynir',
    priceAdjustment: 20,
    group: { id: 'g1', displayName: 'Ekstralar' },
    ingredients: [
      { id: 'x', stockItemId: 's1', quantity: '0.050', stockItem: { id: 's1', name: 'Kaşar', unit: 'KG' } },
    ],
  },
  {
    id: 'm2',
    displayName: 'Az pişmiş',
    priceAdjustment: 0,
    group: { id: 'g2', displayName: 'Pişme' },
    ingredients: [],
  },
];

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: { name?: string }) => (o?.name ? `${k}:${o.name}` : k),
  }),
}));
vi.mock('../stockManagementApi', () => ({
  useModifierIngredients: () => ({ data: options, isLoading: false, isError: false }),
  useSetModifierIngredients: () => ({ mutate, isPending: false }),
  useStockItems: () => ({
    data: [
      { id: 's1', name: 'Kaşar', unit: 'KG' },
      { id: 's2', name: 'Lavaş', unit: 'PCS' },
    ],
  }),
}));

describe('OptionStockSection', () => {
  beforeEach(() => mutate.mockReset());

  it('shows what each option draws and that the others draw nothing', () => {
    render(<OptionStockSection />);
    expect(screen.getByText(/Kaşar 0.05 units.KG/)).toBeInTheDocument();
    expect(screen.getByText('optionStock.none')).toBeInTheDocument();
  });

  it('links a stock item to an option', () => {
    render(<OptionStockSection />);
    fireEvent.click(screen.getByLabelText('optionStock.edit:Az pişmiş'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 's2' } });
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } });
    fireEvent.click(screen.getByText('common.save'));
    expect(mutate.mock.calls[0][0]).toEqual({
      modifierId: 'm2',
      ingredients: [{ stockItemId: 's2', quantity: 2 }],
    });
  });

  it('removing the last row unlinks the option', () => {
    render(<OptionStockSection />);
    fireEvent.click(screen.getByLabelText('optionStock.edit:Ekstra peynir'));
    fireEvent.click(screen.getByLabelText('common.delete'));
    fireEvent.click(screen.getByText('common.save'));
    expect(mutate.mock.calls[0][0]).toEqual({ modifierId: 'm1', ingredients: [] });
  });
});
