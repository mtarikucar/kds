import { act, fireEvent, render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { toast } from 'sonner';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import floorPlan from '../../i18n/locales/en/floorPlan.json';
import { captureMessage } from '../../sentry.config';
import ArrivalHost from './ArrivalHost';
import { useArrivalStore } from './arrivalStore';

type Landed = () => void;
const world = vi.hoisted(() => ({
  voyages: [] as { o: { from?: unknown; patient?: boolean; tired: (ms: number) => void }; skip: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[],
  fly: vi.fn(),
  town: vi.fn(),
}));
vi.mock('./towns', () => ({ townOf: world.town }));
vi.mock('../../sentry.config', () => ({ captureMessage: vi.fn() }));
vi.mock('../floor-plan/venue3d/world/stage', () => ({ flyStage: world.fly }));
vi.mock('./town/voyage', () => ({
  Voyage: class {
    skip = vi.fn();
    dispose = vi.fn();
    constructor(_: HTMLElement, public o: never) {
      world.voyages.push(this as never);
    }
  },
}));

const karakoy = { name: 'Karaköy', of: 'Lokanta', lat: 41.0236, lng: 28.9772 };
const kadikoy = { name: 'Kadıköy', of: 'Lokanta', lat: 40.9866, lng: 29.0254 };
const start = (flight: Parameters<ReturnType<typeof useArrivalStore.getState>['start']>[0]) => act(() => useArrivalStore.getState().start(flight));
/** The scripts are there, and the page has gone behind the picture. */
const taken = () => act(() => vi.advanceTimersByTimeAsync(400));

describe('ArrivalHost', () => {
  beforeAll(() => {
    i18next.addResourceBundle('en', 'floorPlan', floorPlan);
  });
  beforeEach(() => {
    vi.useFakeTimers();
    world.voyages.length = 0;
    world.fly.mockReset();
    world.town.mockReset().mockResolvedValue({ v: 1 });
    act(() => useArrivalStore.getState().end());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is not there without a flight', () => {
    const { container } = render(<ArrivalHost />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lands at the restaurant, then gets out of the way', async () => {
    render(<ArrivalHost />);
    start({ from: null, to: karakoy });
    expect(screen.getByRole('dialog', { name: /Karaköy/ })).toBeInTheDocument();
    expect(screen.getByText('Lokanta')).toBeInTheDocument();
    expect(screen.getByText('Karaköy')).toBeInTheDocument();
    // Whose maps these are has to be on the same screen.
    for (const name of [/OpenStreetMap/, /Overture/, /Copernicus/]) expect(screen.getByRole('link', { name })).toHaveAttribute('href', expect.stringMatching(/^https:/));

    await taken();
    const [, leaving, landed] = world.fly.mock.calls[0] as [unknown, boolean, Landed];
    expect(leaving).toBe(false);
    act(landed);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(useArrivalStore.getState().flight).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(world.voyages[0].dispose).toHaveBeenCalled();
  });

  it('clears away the welcome message, which lies over the name on a phone', () => {
    const dismiss = vi.spyOn(toast, 'dismiss');
    render(<ArrivalHost />);
    expect(dismiss).not.toHaveBeenCalled();
    start({ from: null, to: karakoy });
    expect(dismiss).toHaveBeenCalledWith();
    dismiss.mockRestore();
  });

  it('leaves a device alone that cannot keep up, and tells us', async () => {
    render(<ArrivalHost />);
    start({ from: null, to: karakoy });
    await taken();
    world.voyages[0].o.tired(71.6);
    expect(Number(localStorage.getItem('arrival.tired'))).toBeGreaterThan(Date.now());
    expect(captureMessage).toHaveBeenCalledWith('Landing given up: 72 ms a frame');
    localStorage.clear();
  });

  it('says where it goes and how far that is when the branch changes', async () => {
    render(<ArrivalHost />);
    start({ from: karakoy, to: kadikoy });
    expect(screen.getByText('Kadıköy')).toBeInTheDocument();
    expect(screen.getByText(/5\.8 km/)).toHaveTextContent('Karaköy');
    await taken();
    expect(world.town).toHaveBeenCalledTimes(2);
    const [east, south] = (world.voyages[0].o.from as { way: number[] }).way;
    expect(east).toBeCloseTo(4.05, 1);
    expect(south).toBeCloseTo(4.12, 1);
    expect(world.fly.mock.calls[0][1]).toBe(true);
  });

  it('is over with one key, even before it has begun', async () => {
    render(<ArrivalHost />);
    start({ from: null, to: karakoy });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(useArrivalStore.getState().landed || !useArrivalStore.getState().flight).toBe(true);
    await taken();
    expect(world.fly).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('takes the flight straight down when somebody skips it', async () => {
    render(<ArrivalHost />);
    start({ from: null, to: karakoy });
    await taken();
    fireEvent.click(screen.getByRole('button', { name: floorPlan.arrival.skip }));
    expect(world.voyages[0].skip).toHaveBeenCalledTimes(1);
  });

  it('says what it is waiting for when the map takes its time', async () => {
    let come: (file: unknown) => void = () => undefined;
    world.town.mockReturnValue(new Promise((done) => (come = done)));
    render(<ArrivalHost />);
    start({ from: null, to: karakoy, fresh: true });
    await taken();
    expect(world.voyages[0].o.patient).toBe(true);
    expect(screen.queryByText(floorPlan.arrival.preparing)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByText(floorPlan.arrival.preparing)).toBeInTheDocument();
    await act(async () => come({ v: 1 }));
    expect(screen.queryByText(floorPlan.arrival.preparing)).toBeNull();
  });

  it('gives the page back when the pictures cannot be drawn', async () => {
    world.fly.mockImplementation(() => {
      throw new Error('no graphics');
    });
    render(<ArrivalHost />);
    start({ from: null, to: karakoy });
    await taken();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never keeps the page for longer than it may', async () => {
    render(<ArrivalHost />);
    start({ from: null, to: karakoy });
    await act(() => vi.advanceTimersByTimeAsync(46_000));
    expect(world.voyages[0].skip).toHaveBeenCalled();
  });
});
