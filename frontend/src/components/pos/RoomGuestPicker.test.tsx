import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../../lib/api-error', () => ({ getApiErrorMessage: (_e: unknown, fb: string) => fb }));
vi.mock('../../features/hotelPms/hotelPmsApi', () => ({
  useInHouseGuests: () => ({
    data: [
      { roomId: 1, roomNumber: '101', reservationRef: '1:1', guestName: 'Eric Martin' },
      { roomId: 2, roomNumber: '102', reservationRef: '2:1', guestName: 'Ayşe Yılmaz' },
    ],
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  }),
}));

import RoomGuestPicker from './RoomGuestPicker';

describe('RoomGuestPicker', () => {
  it('filters by room or name and returns the picked guest', () => {
    const onChange = vi.fn();
    render(<RoomGuestPicker value={null} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('payment.room.search'), { target: { value: 'ayşe' } });
    expect(screen.queryByText('Eric Martin')).toBeNull();
    fireEvent.click(screen.getByText('Ayşe Yılmaz'));
    expect(onChange).toHaveBeenCalledWith({
      reservationRef: '2:1',
      roomNumber: '102',
      guestName: 'Ayşe Yılmaz',
    });
  });
});
