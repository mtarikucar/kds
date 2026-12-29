import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import i18n from '../../i18n/config';

vi.mock('../../features/tables/tablesApi', () => ({
  useTables: () => ({
    data: [
      { id: 'a', number: '1', status: 'OCCUPIED' },
      { id: 'b', number: '2', status: 'AVAILABLE' },
    ],
    isLoading: false,
  }),
}));

import TableMergeModal from './TableMergeModal';

describe('TableMergeModal', () => {
  it('says in words which tables are taken', async () => {
    await i18n.changeLanguage('tr');
    render(
      <TableMergeModal isOpen onClose={vi.fn()} onMerge={vi.fn()} onUnmerge={vi.fn()} onUnmergeAll={vi.fn()} />,
    );
    expect(await screen.findByText('Dolu')).toBeInTheDocument();
    expect(screen.getByText('Müsait')).toBeInTheDocument();
    expect(screen.queryByText(/tableStatuses/)).not.toBeInTheDocument();
  });
});
