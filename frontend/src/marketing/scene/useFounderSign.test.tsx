import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api', () => ({ default: { get } }));

import { OPEN_SIGN, TURN_MS, useFounderSign } from './useFounderSign';

const show = async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useFounderSign(), { wrapper });
  await act(() => vi.advanceTimersByTimeAsync(10));
  return hook.result;
};

describe('the sign of the homepage restaurant', () => {
  let random: { mockRestore: () => void };
  beforeEach(() => {
    vi.useFakeTimers();
    random = vi.spyOn(Math, 'random').mockReturnValue(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    random.mockRestore();
  });

  it('is offered to the visitor while there is no founder, or no answer', async () => {
    get.mockResolvedValueOnce({ data: { names: [] } });
    expect((await show()).current).toBe(OPEN_SIGN);
    get.mockRejectedValueOnce(new Error('offline'));
    expect((await show()).current).toBe(OPEN_SIGN);
  });

  it('gives every founder a turn and starts over', async () => {
    get.mockResolvedValueOnce({ data: { names: ['A', 'B', 'C'] } });
    const sign = await show();
    const seen = [sign.current];
    for (let i = 0; i < 3; i++) {
      await act(() => vi.advanceTimersByTimeAsync(TURN_MS));
      seen.push(sign.current);
    }
    expect(seen).toEqual(['A', 'B', 'C', 'A']);
  });
});
