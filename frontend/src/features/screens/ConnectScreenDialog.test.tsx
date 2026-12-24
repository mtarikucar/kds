import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ devices: [] as { id: string; status: string }[], mutate: vi.fn() }));
vi.mock('../devices/devicesApi', () => ({
  useListDevices: () => ({ data: h.devices }),
  useCreateDeviceSlot: () => ({ mutate: h.mutate, isPending: false }),
}));

import ConnectScreenDialog from './ConnectScreenDialog';

const dialog = () => (
  <MemoryRouter>
    <ConnectScreenDialog branchId="b1" kind="kds_screen" suggestedName="Kitchen screen" onClose={vi.fn()} />
  </MemoryRouter>
);
const slot = (minutes: number) => ({
  id: 'd1', name: 'Grill', status: 'unprovisioned', pairCode: 'A4F9K2',
  pairCodeExpiresAt: new Date(Date.now() + minutes * 60_000).toISOString(),
});

describe('ConnectScreenDialog', () => {
  beforeEach(() => {
    h.devices = [];
    h.mutate.mockReset();
  });

  it('shows the code, then says so once the screen has connected', () => {
    h.mutate.mockImplementation((_input, o) => o.onSuccess(slot(10)));
    const { rerender } = render(dialog());
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Grill' } });
    fireEvent.click(screen.getByRole('button', { name: 'Get a code' }));
    expect(h.mutate.mock.calls[0][0]).toEqual({ kind: 'kds_screen', branchId: 'b1', name: 'Grill' });
    expect(screen.getByTestId('screen-code')).toHaveTextContent('A4F9K2');

    h.devices = [{ id: 'd1', status: 'online' }];
    rerender(dialog());
    expect(screen.getByText('Grill is connected')).toBeInTheDocument();
  });

  it('offers a new code when the old one has run out', () => {
    h.mutate.mockImplementation((_input, o) => o.onSuccess(slot(-1)));
    render(dialog());
    fireEvent.click(screen.getByRole('button', { name: 'Get a code' }));
    expect(screen.queryByTestId('screen-code')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Get a new code' }));
    expect(h.mutate).toHaveBeenCalledTimes(2);
  });
});
