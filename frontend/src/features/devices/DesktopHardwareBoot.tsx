import { useEffect } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { API_URL } from '../../lib/env';
import { CallerIdService, HardwareService, isTauri } from '../../lib/tauri';
import { useAuthStore } from '../../store/authStore';

interface HardwareRow {
  id: string;
  name?: string;
  device_type?: string;
  enabled?: boolean;
  connection?: {
    connection_type?: string;
    config?: { port?: string | number; serial_port?: string; baud_rate?: number | string };
  };
}

/** The COM port + baud of the first enabled Çağrı-ID row, if any. */
export function pickCallerIdPort(rows: HardwareRow[] | undefined) {
  const row = (rows ?? []).find(
    (r) => r.device_type === 'CALLER_ID' && r.enabled !== false,
  );
  if (!row) return null;
  const cfg = row.connection?.config ?? {};
  const port =
    typeof cfg.port === 'string' && cfg.port.trim()
      ? cfg.port.trim()
      : typeof cfg.serial_port === 'string'
        ? cfg.serial_port.trim()
        : '';
  if (!port) return null;
  const baud = Number(cfg.baud_rate);
  return { port, baudRate: Number.isFinite(baud) && baud > 0 ? baud : 9600 };
}

/**
 * Desktop app only: connect this computer's printers, cash drawer and
 * Çağrı-ID box as soon as the user is signed in, on every screen.
 *
 * Before this, hardware was initialised only while the branch "Hardware"
 * settings tab was open, so after every app restart the POS had no printer
 * until someone visited that tab.
 */
export default function DesktopHardwareBoot() {
  // Keyed on the user, not the token: a token refresh must not reconnect
  // every device and restart the caller-ID listener.
  const userId = useAuthStore((s) => s.user?.id ?? null);

  useEffect(() => {
    const accessToken = useAuthStore.getState().accessToken;
    if (!isTauri() || !userId || !accessToken) return;
    let cancelled = false;
    let unlistenCall: (() => void) | undefined;

    (async () => {
      try {
        await HardwareService.initialize(API_URL, accessToken);
      } catch (err) {
        console.error('Desktop hardware init failed:', err);
      }

      try {
        const { data } = await api.get<{ devices: HardwareRow[] }>('/hardware/config');
        const caller = pickCallerIdPort(data?.devices);
        if (cancelled) return;
        if (caller) {
          unlistenCall = await CallerIdService.onCall(async ({ phone }) => {
            try {
              await api.post('/v1/caller/local-call', { phone, kind: 'incoming' });
            } catch (err) {
              console.error('Caller-ID report failed:', err);
            }
          });
          await CallerIdService.start(caller.port, caller.baudRate);
        } else {
          await CallerIdService.stop();
        }
      } catch (err) {
        console.error('Caller-ID setup failed:', err);
        toast.error('Çağrı-ID cihazı başlatılamadı. Ayarlardaki seri portu kontrol edin.');
      }
    })();

    return () => {
      cancelled = true;
      unlistenCall?.();
    };
  }, [userId]);

  return null;
}
