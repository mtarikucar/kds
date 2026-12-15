import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import api from '../../lib/api';
import { isOfflineError } from '../../lib/offline/offlineError';
import { pendingCount, useOutboxStore } from '../../lib/offline/outbox';

const RETRY_MS = 15_000;

/**
 * Sends the offline outbox as soon as the server is reachable again: on
 * start, on the browser's "online" event and every 15 seconds while there is
 * something waiting or the terminal is marked offline. Mounted once in the
 * app shell.
 */
export async function syncOutboxNow(): Promise<void> {
  const store = useOutboxStore.getState();
  if (pendingCount(store.entries) > 0) {
    const result = await store.flush(api);
    if (result.sent > 0) {
      toast.success(
        i18n.t('pos:offline.synced', {
          count: result.sent,
          defaultValue: '{{count}} bekleyen işlem sunucuya gönderildi.',
        }),
      );
    }
    if (result.failed > 0) {
      toast.error(
        i18n.t('pos:offline.syncFailed', {
          count: result.failed,
          defaultValue: '{{count}} işlem sunucu tarafından kabul edilmedi. Ayrıntı üstteki uyarıda.',
        }),
      );
    }
    return;
  }
  if (store.offlineSince) {
    // Nothing waiting, but the last request failed: check whether the server
    // answers again so the offline notice can go away.
    try {
      await api.get('/pos-settings', { timeout: 8000 });
      store.markOnline();
    } catch (error) {
      if (!isOfflineError(error)) store.markOnline();
    }
  }
}

export function useOutboxSync(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      const before = useOutboxStore.getState().entries.length;
      try {
        await syncOutboxNow();
      } finally {
        running = false;
      }
      if (useOutboxStore.getState().entries.length < before) {
        queryClient.invalidateQueries({ queryKey: ['orders'], refetchType: 'all' });
        queryClient.invalidateQueries({ queryKey: ['tables'] });
        queryClient.invalidateQueries({ queryKey: ['payments'] });
      }
    };

    void run();
    const onOnline = () => void run();
    window.addEventListener('online', onOnline);
    const timer = setInterval(() => {
      const s = useOutboxStore.getState();
      if (pendingCount(s.entries) > 0 || s.offlineSince) void run();
    }, RETRY_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
    };
  }, [queryClient]);
}
