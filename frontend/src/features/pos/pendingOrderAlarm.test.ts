import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import * as alarm from './pendingOrderAlarm';

describe('usePendingOrderAlarm', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('rings while orders wait and stops when the list empties', () => {
    const { result, rerender } = renderHook(({ n }) => alarm.usePendingOrderAlarm(n), {
      initialProps: { n: 2 },
    });
    expect(result.current).toBe(true);
    rerender({ n: 0 });
    expect(result.current).toBe(false);
  });

  it('stays silent when the device switch is off', () => {
    alarm.setPendingAlarmEnabled(false);
    const { result } = renderHook(() => alarm.usePendingOrderAlarm(3));
    expect(result.current).toBe(false);
    alarm.setPendingAlarmEnabled(true);
    expect(alarm.isPendingAlarmEnabled()).toBe(true);
  });
});
