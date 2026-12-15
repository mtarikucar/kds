import { useCallback, useEffect, useRef, useState } from 'react';
import { initializeSocket, disconnectSocket } from '../../lib/socket';
import type { IncomingCall } from './callerApi';

/** How long an ended / missed call stays on screen. */
const LINGER_MS = { ended: 4_000, missed: 30_000 } as const;
const MAX_CALLS = 3;

/**
 * Live calls for the POS popup, from the `caller:event` socket push.
 * A ring adds a card; answered keeps it; ended fades it after a moment;
 * missed stays a while so somebody can call back.
 */
export function useIncomingCalls() {
  const [calls, setCalls] = useState<IncomingCall[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((callId: string) => {
    const t = timers.current.get(callId);
    if (t) clearTimeout(t);
    timers.current.delete(callId);
    setCalls((prev) => prev.filter((c) => c.callId !== callId));
  }, []);

  useEffect(() => {
    const socket = initializeSocket();
    const onEvent = (ev: IncomingCall) => {
      if (!ev || !ev.callId) return;
      setCalls((prev) => {
        const existing = prev.find((c) => c.callId === ev.callId);
        if (!existing) {
          if (ev.kind !== 'incoming' && ev.kind !== 'missed') return prev;
          return [ev, ...prev].slice(0, MAX_CALLS);
        }
        // Later events carry no lookup; keep the ring's customer data.
        return prev.map((c) => (c.callId === ev.callId ? { ...c, kind: ev.kind } : c));
      });
      if (ev.kind === 'ended' || ev.kind === 'missed') {
        const old = timers.current.get(ev.callId);
        if (old) clearTimeout(old);
        timers.current.set(
          ev.callId,
          setTimeout(() => dismiss(ev.callId), LINGER_MS[ev.kind]),
        );
      }
    };
    socket.on('caller:event', onEvent);
    const pending = timers.current;
    return () => {
      socket.off('caller:event', onEvent);
      disconnectSocket();
      pending.forEach((t) => clearTimeout(t));
      pending.clear();
    };
  }, [dismiss]);

  return { calls, dismiss };
}
