import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * Specs for TableSelectionModal — review C5: the modal's fetch interpolates
 * tenantId into /tables/public/:tenantId. Both cart pages used to omit the
 * prop, so every dine-in guest hit /tables/public/undefined and the table
 * picker dead-ended. tenantId is REQUIRED now; assert the fetch URL actually
 * carries it.
 */

const get = vi.fn();
vi.mock('../../lib/api', () => ({
  default: { get: (...a: unknown[]) => get(...a) },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, fb?: string) => (typeof fb === 'string' ? fb : k),
  }),
}));

vi.mock('../../i18n/config', () => ({ default: { t: (k: string) => k } }));

import TableSelectionModal from './TableSelectionModal';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TableSelectionModal — C5 tenant-scoped fetch', () => {
  it('fetches the public tables of the GIVEN tenant (no /undefined dead-end)', async () => {
    get.mockResolvedValue({ data: [] });
    render(
      <TableSelectionModal
        isOpen
        onClose={vi.fn()}
        onSelectTable={vi.fn()}
        tenantId="tenant-42"
      />,
    );

    await waitFor(() => expect(get).toHaveBeenCalled());
    const [url] = get.mock.calls[0] as [string];
    expect(url).toBe('/tables/public/tenant-42');
    expect(url).not.toContain('undefined');
  });

  it('picks an occupied table with one tap', async () => {
    const onSelectTable = vi.fn();
    get.mockResolvedValue({
      data: [{ id: 'tb-1', number: 'A1', capacity: 4, status: 'OCCUPIED' }],
    });
    render(
      <TableSelectionModal
        isOpen
        onClose={vi.fn()}
        onSelectTable={onSelectTable}
        tenantId="tenant-42"
      />,
    );
    // One tap is the whole answer; an occupied table is the guest's own.
    fireEvent.click(await screen.findByText('A1'));
    expect(onSelectTable).toHaveBeenCalledWith('tb-1');
  });
});
