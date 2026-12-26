import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Reservation, Table } from '../../../types';
import { SeatDialog } from './SeatDialog';

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const table = (id: string, status: string) =>
  ({ id, number: id, status, capacity: 4 }) as unknown as Table;
const party = { id: 'r1', tableId: 't1', customerName: 'Ayşe', guestCount: 2 } as unknown as Reservation;

const open = (tables: Table[]) => {
  const onSeat = vi.fn();
  render(<SeatDialog reservation={party} tables={tables} isSeating={false} onSeat={onSeat} onClose={vi.fn()} />);
  return onSeat;
};

describe('SeatDialog', () => {
  it('lets the host say that the party already sits at its taken table', () => {
    const onSeat = open([table('t1', 'OCCUPIED'), table('t2', 'AVAILABLE')]);
    fireEvent.click(screen.getByText('seatDialog.alreadyThere'));
    expect(onSeat).toHaveBeenCalledWith('t1');
  });

  it('does not offer that while the planned table is free', () => {
    open([table('t1', 'AVAILABLE')]);
    expect(screen.queryByText('seatDialog.alreadyThere')).toBeNull();
  });
});
