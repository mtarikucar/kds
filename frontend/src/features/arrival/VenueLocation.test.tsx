import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { entryLeft, useArrivalStore } from './arrivalStore';

const drawnBy = vi.hoisted(() => ({ now: 'chip' }));
vi.mock('../floor-plan/venue3d/graphics', () => ({ graphics: () => drawnBy.now }));
const told = vi.hoisted(() => ({ branches: undefined as unknown }));
vi.mock('../branches/branchesApi', () => ({ useListBranches: () => ({ data: told.branches }) }));
vi.mock('../../hooks/useCurrency', () => ({ useGetTenantSettings: () => ({ data: { name: 'Lokanta' }, isError: false }) }));
vi.mock('./VenueLocationModal', () => ({
  default: ({ onSaved, onClose }: { onSaved: (at: { lat: number; lng: number }) => void; onClose: () => void }) => (
    <div role="dialog">
      <button type="button" onClick={() => onSaved({ lat: 41, lng: 29 })}>save</button>
      <button type="button" onClick={onClose}>close</button>
    </div>
  ),
}));

import { LocationInvite, useBranchPlace } from './VenueLocation';

/** What the menu on the dashboard offers. */
function LocationButton() {
  const here = useBranchPlace();
  return here && <><button type="button" onClick={here.edit}>addLocation</button>{here.editor}</>;
}

const branch = (id: string, at: { latitude?: number; longitude?: number } = {}) => ({ id, name: id, isHeadquarters: false, latitude: null, longitude: null, ...at });
const flight = () => useArrivalStore.getState().flight;
const invitation = () => screen.queryByRole('button', { name: /addHint/ });
/** Opens the window; its script comes a moment later. */
const press = async (button: HTMLElement) => {
  fireEvent.click(button);
  await screen.findByRole('dialog');
};

describe('the place of a venue', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    drawnBy.now = 'chip';
    told.branches = [branch('a'), branch('b', { latitude: 40, longitude: 28 })];
    useBranchScopeStore.setState({ branchId: 'a' });
    act(() => useArrivalStore.getState().end());
  });

  it('invites to put a branch on the map that is not there yet, and lands as soon as it is', async () => {
    render(<LocationInvite />);
    await press(invitation()!);
    fireEvent.click(screen.getByText('save'));
    expect(flight()).toEqual({ from: null, to: { name: 'a', of: 'Lokanta', lat: 41, lng: 29 }, fresh: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    // That was the landing of this sign-in.
    expect(entryLeft()).toBe(false);
  });

  it('says nothing before the places are known, nor where there is one', () => {
    told.branches = undefined;
    const { rerender } = render(<LocationInvite />);
    expect(invitation()).toBeNull();
    told.branches = [branch('a'), branch('b', { latitude: 40, longitude: 28 })];
    rerender(<LocationInvite className="" />);
    expect(invitation()).not.toBeNull();
    act(() => useBranchScopeStore.setState({ branchId: 'b' }));
    expect(invitation()).toBeNull();
  });

  it('stays away once somebody has waved it off, for that branch', () => {
    const { unmount } = render(<LocationInvite />);
    fireEvent.click(screen.getByRole('button', { name: /later/ }));
    expect(invitation()).toBeNull();
    unmount();
    render(<LocationInvite />);
    expect(invitation()).toBeNull();
    told.branches = [branch('a'), branch('c')];
    act(() => useBranchScopeStore.setState({ branchId: 'c' }));
    expect(invitation()).not.toBeNull();
  });

  it('promises no landing to a device that has none; the button is still there', () => {
    drawnBy.now = 'software';
    render(<><LocationInvite /><LocationButton /></>);
    expect(invitation()).toBeNull();
    expect(screen.getByRole('button', { name: /addLocation/ })).toBeInTheDocument();
  });

  it('shows the landing to whoever presses for it, and otherwise says that the place is kept', async () => {
    const kept = vi.spyOn(toast, 'success').mockReturnValue(1);
    localStorage.setItem('dashboard.venueView', '2d');
    render(<LocationButton />);
    await press(screen.getByRole('button'));
    fireEvent.click(screen.getByText('save'));
    expect(flight()).toMatchObject({ to: { lat: 41 } });
    expect(kept).not.toHaveBeenCalled();

    act(() => useArrivalStore.getState().end());
    drawnBy.now = 'software';
    await press(screen.getByRole('button'));
    fireEvent.click(screen.getByText('save'));
    expect(flight()).toBeNull();
    expect(kept).toHaveBeenCalledTimes(1);
    kept.mockRestore();
  });
});
