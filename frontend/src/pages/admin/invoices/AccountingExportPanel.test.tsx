import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  saveBlob: vi.fn(),
}));
vi.mock('../../../lib/api', () => ({
  default: {
    get: (...a: unknown[]) => h.get(...a),
    patch: (...a: unknown[]) => h.patch(...a),
  },
}));
vi.mock('../../../lib/saveBlob', () => ({ saveBlob: h.saveBlob }));
vi.mock('../../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n}`,
}));

import AccountingExportPanel from './AccountingExportPanel';

let preview: object;
const files = () =>
  h.get.mock.calls.filter(([url]) => url === '/accounting-export/file');

beforeEach(() => {
  vi.clearAllMocks();
  preview = {
    vouchers: 60,
    lucaFiles: 2,
    kinds: [{ kind: 'EXPENSE', records: 60, amount: 600 }],
    warnings: [{ code: 'OTHER_METHOD', records: 3, amount: 30 }],
  };
  h.get.mockImplementation(async (url: string) => ({
    data: url.endsWith('/preview')
      ? preview
      : url.endsWith('/account-codes')
        ? {
            codes: { cash: '100.01', bank: '102' },
            defaults: { cash: '100', bank: '102' },
          }
        : new Blob(['x']),
  }));
  h.patch.mockResolvedValue({
    data: { codes: { cash: '100.02' }, defaults: { cash: '100' } },
  });
});

const show = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <AccountingExportPanel />
    </QueryClientProvider>,
  );

describe('AccountingExportPanel', () => {
  it('offers one button per Luca file and one file for other programs', async () => {
    show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'File 2 / 2' }),
    );
    await waitFor(() => expect(h.saveBlob).toHaveBeenCalled());
    expect(files()[0][1].params).toMatchObject({ format: 'luca', part: 2 });
    expect(h.saveBlob.mock.calls[0][1]).toMatch(/-luca-2\.xlsx$/);
    expect(screen.getByText(/no clear payment method: 3 \(₺30\)/)).toBeVisible();

    await userEvent.click(screen.getByRole('radio', { name: /Other software/ }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Download Excel' }),
    );
    await waitFor(() => expect(files()).toHaveLength(2));
    expect(files()[1][1].params).toMatchObject({ format: 'general' });
  });

  it('says so when the period is empty', async () => {
    preview = { vouchers: 0, lucaFiles: 0, kinds: [], warnings: [] };
    show();
    expect(
      await screen.findByText('Nothing to export for these dates'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });

  it('sends only the ledger codes that were changed', async () => {
    show();
    const cash = await screen.findByLabelText('Cash');
    expect(cash).toHaveValue('100.01');
    await userEvent.clear(cash);
    await userEvent.type(cash, '100.02');
    await userEvent.click(screen.getByRole('button', { name: 'Save codes' }));
    await waitFor(() =>
      expect(h.patch).toHaveBeenCalledWith('/accounting-export/account-codes', {
        codes: { cash: '100.02' },
      }),
    );
  });
});
