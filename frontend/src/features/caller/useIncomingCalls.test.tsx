import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const handlers: Record<string, (ev: any) => void> = {};
const socket = {
  on: vi.fn((e: string, h: any) => {
    handlers[e] = h;
  }),
  off: vi.fn(),
};
vi.mock('../../lib/socket', () => ({
  initializeSocket: () => socket,
  disconnectSocket: vi.fn(),
}));

import { useIncomingCalls } from './useIncomingCalls';

const ring = { callerEventId: 'e', callId: 'c1', kind: 'incoming', phone: '+90', customer: null, orderCount: 0, recentOrders: [] };

describe('useIncomingCalls', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('adds a ring, keeps its data through answer, and clears it after the call ends', () => {
    const { result } = renderHook(() => useIncomingCalls());
    act(() => handlers['caller:event']({ ...ring, customer: { name: 'Ayşe' } }));
    expect(result.current.calls).toHaveLength(1);
    act(() => handlers['caller:event']({ callId: 'c1', kind: 'answered', customer: null }));
    expect(result.current.calls[0].kind).toBe('answered');
    expect(result.current.calls[0].customer?.name).toBe('Ayşe');
    act(() => handlers['caller:event']({ callId: 'c1', kind: 'ended' }));
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.calls).toHaveLength(0);
  });

  it('ignores an end for a call it never saw ring', () => {
    const { result } = renderHook(() => useIncomingCalls());
    act(() => handlers['caller:event']({ callId: 'zz', kind: 'ended' }));
    expect(result.current.calls).toHaveLength(0);
  });
});
