import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api', () => ({ api: { get } }));

const place = { name: 'Main', lat: 41.0236, lng: 28.9772 };
const town = { v: 1, radius: 600 };
/** What was asked before is forgotten: as after a visit. */
const fresh = async () => {
  vi.resetModules();
  return (await import('./towns')).townOf;
};

describe('townOf', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    get.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks once per visit, whoever wants to know', async () => {
    get.mockResolvedValue({ status: 200, data: town });
    const townOf = await fresh();
    expect(await townOf(place)).toBe(town);
    expect(await townOf({ ...place, name: 'The same place' })).toBe(town);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/v1/town-maps', { params: { lat: 41.0236, lng: 28.9772, v: 1 } });
  });

  it('waits while the server is still making it', async () => {
    get.mockResolvedValueOnce({ status: 202 }).mockResolvedValueOnce({ status: 202 }).mockResolvedValueOnce({ status: 200, data: town });
    const townOf = await fresh();
    const answer = townOf(place);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await answer).toBe(town);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('does not wait for ever', async () => {
    get.mockResolvedValue({ status: 202 });
    const townOf = await fresh();
    const answer = townOf(place);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await answer).toBeNull();
  });

  it('has none where there is none, and asks again next time', async () => {
    const townOf = await fresh();
    get.mockResolvedValueOnce({ status: 204 });
    expect(await townOf(place)).toBeNull();
    get.mockRejectedValueOnce(new Error('offline'));
    expect(await townOf(place)).toBeNull();
    // A server that is ahead of this page.
    get.mockResolvedValueOnce({ status: 200, data: { ...town, v: 2 } });
    expect(await townOf(place)).toBeNull();
    get.mockResolvedValueOnce({ status: 200, data: town });
    expect(await townOf(place)).toBe(town);
  });
});
