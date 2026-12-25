import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import enStock from '../../../i18n/locales/en/stock.json';
import type { StockImportRow } from '../stockManagementApi';

const parse = { mutate: vi.fn(), isPending: false };
const commit = { mutate: vi.fn(), isPending: false };
vi.mock('../stockManagementApi', () => ({
  useParseStockSheet: () => parse,
  useCommitStockImport: () => commit,
  fetchStockSheet: vi.fn(),
}));
vi.mock('../../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n}`,
}));

import StockImportModal from './StockImportModal';

const row = (over: Partial<StockImportRow>): StockImportRow => ({
  line: 2,
  name: 'Beef',
  unit: 'KG',
  existing: null,
  problem: null,
  ...over,
});

const choose = () =>
  fireEvent.change(screen.getByLabelText('Choose a file'), {
    target: { files: [new File(['x'], 'stock.csv')] },
  });

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', enStock, true, true);
});
beforeEach(() => vi.clearAllMocks());

describe('StockImportModal', () => {
  it('shows what each line does and saves only the ones without a problem', () => {
    parse.mutate.mockImplementation((_f, o) =>
      o.onSuccess([
        row({ line: 2, currentStock: 5 }),
        row({
          line: 3,
          name: 'Milk',
          currentStock: 4,
          existing: { name: 'Milk', unit: 'L', currentStock: 9 },
        }),
        row({ line: 4, name: 'Oil', unit: undefined, problem: 'UNIT_MISSING' }),
        row({ line: 5, name: 'Salt', problem: 'DUPLICATE' }),
      ])
    );
    render(<StockImportModal onClose={() => {}} />);
    choose();

    expect(screen.getByText('New item will be added')).toBeTruthy();
    expect(screen.getByText('Quantity goes from 9 to 4')).toBeTruthy();
    expect(screen.getByText('Listed twice in the file')).toBeTruthy();

    // The one problem that can be fixed here.
    fireEvent.change(screen.getByLabelText('Unit: Oil'), {
      target: { value: 'L' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save (3 lines)' }));
    expect(
      commit.mutate.mock.calls[0][0].map((r: StockImportRow) => [r.name, r.unit])
    ).toEqual([
      ['Beef', 'KG'],
      ['Milk', 'KG'],
      ['Oil', 'L'],
    ]);
  });

  it('says in words why a file was refused', () => {
    parse.mutate.mockImplementation((_f, o) =>
      o.onError({ response: { data: { message: 'STOCK_IMPORT_OLD_EXCEL' } } })
    );
    render(<StockImportModal onClose={() => {}} />);
    choose();
    expect(screen.getByRole('alert').textContent).toMatch(/Save it as .xlsx/);
  });
});
