import { useEffect, useState } from 'react';

/**
 * "Siparişi ekrandan kabul edene kadar zil çalar": while at least one
 * guest order waits for approval, the POS rings every few seconds. Accepting
 * or rejecting the last one (the pending list empties) stops it. A per-device
 * switch lets a noisy venue turn it off; it defaults to on.
 */
const STORAGE_KEY = 'pos.pendingOrderAlarm';
const RING_EVERY_MS = 4000;

export const isPendingAlarmEnabled = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};

export const setPendingAlarmEnabled = (on: boolean) => {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    window.dispatchEvent(new Event('pending-order-alarm'));
  } catch {
    /* storage blocked: stays on */
  }
};

/** Reactive view of the per-device switch. */
export const usePendingAlarmEnabled = (): [boolean, (on: boolean) => void] => {
  const [on, setOn] = useState(isPendingAlarmEnabled);
  useEffect(() => {
    const sync = () => setOn(isPendingAlarmEnabled());
    window.addEventListener('pending-order-alarm', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pending-order-alarm', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return [on, setPendingAlarmEnabled];
};

let ctx: AudioContext | null = null;

/** Two-tone "ding-dong", louder than the one-shot socket beep. */
export const playBell = () => {
  try {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return;
    ctx = ctx ?? new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    [[988, 0], [784, 0.35]].forEach(([freq, at]) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(ctx!.destination);
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.45, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.6);
      osc.start(now + at);
      osc.stop(now + at + 0.65);
    });
  } catch {
    /* no audio device: the on-screen badge still shows */
  }
};

/** Rings until `pendingCount` drops to 0 (or the device switch is off). */
export const usePendingOrderAlarm = (pendingCount: number) => {
  const [enabled] = usePendingAlarmEnabled();
  const active = enabled && pendingCount > 0;
  useEffect(() => {
    if (!active) return;
    playBell();
    const id = window.setInterval(playBell, RING_EVERY_MS);
    return () => window.clearInterval(id);
  }, [active]);
  return active;
};
