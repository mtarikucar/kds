import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WifiOff, RefreshCw, AlertTriangle, Trash2 } from 'lucide-react';
import { failedCount, pendingCount, useOutboxStore } from '../../lib/offline/outbox';
import { syncOutboxNow, useOutboxSync } from './useOutboxSync';

const KIND_KEYS: Record<string, string> = {
  createOrder: 'offline.kind.createOrder',
  updateOrder: 'offline.kind.updateOrder',
  createPayment: 'offline.kind.createPayment',
  updateTableStatus: 'offline.kind.updateTableStatus',
};

/**
 * Offline mode notice in the app shell. Shows when the server cannot be
 * reached or writes are waiting to be sent, and lists the writes the server
 * refused so nobody loses a sale silently. Renders nothing otherwise.
 */
export default function OfflineBanner() {
  useOutboxSync();
  const { t } = useTranslation('pos');
  const entries = useOutboxStore((s) => s.entries);
  const offlineSince = useOutboxStore((s) => s.offlineSince);
  const flushing = useOutboxStore((s) => s.flushing);
  const localOrders = useOutboxStore((s) => s.localOrders);
  const discard = useOutboxStore((s) => s.discard);
  const retryFailed = useOutboxStore((s) => s.retryFailed);
  const [open, setOpen] = useState(false);

  const pending = pendingCount(entries);
  const failed = failedCount(entries);
  if (!offlineSince && pending === 0 && failed === 0) return null;

  const failedEntries = entries.filter((e) => e.status === 'failed');
  const offline = Boolean(offlineSince);

  return (
    <div
      role="status"
      className={`border-b px-4 py-2 text-sm ${
        failed > 0
          ? 'bg-red-50 border-red-200 text-red-800'
          : 'bg-amber-50 border-amber-200 text-amber-900'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {failed > 0 ? (
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
        )}
        <span className="font-medium">
          {offline
            ? t('offline.bannerOffline', 'Sunucuya ulaşılamıyor. Çevrimdışı çalışıyorsunuz.')
            : t('offline.bannerSyncing', 'Bağlantı geri geldi, bekleyen işlemler gönderiliyor.')}
        </span>
        {pending > 0 && (
          <span>
            {t('offline.pendingCount', {
              count: pending,
              defaultValue: '{{count}} işlem bu cihazda bekliyor.',
            })}
          </span>
        )}
        {failed > 0 && (
          <button type="button" className="underline" onClick={() => setOpen((v) => !v)}>
            {t('offline.failedCount', {
              count: failed,
              defaultValue: '{{count}} işlem gönderilemedi',
            })}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            retryFailed();
            void syncOutboxNow();
          }}
          disabled={flushing}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-current/30 px-2 py-0.5 text-xs font-medium disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${flushing ? 'animate-spin' : ''}`} aria-hidden />
          {t('offline.retryNow', 'Şimdi gönder')}
        </button>
      </div>

      {open && failedEntries.length > 0 && (
        <ul className="mt-2 space-y-1">
          {failedEntries.map((e) => {
            const local = e.localId ? localOrders[e.localId] : undefined;
            return (
              <li key={e.id} className="flex items-start gap-2 rounded bg-white/70 px-2 py-1">
                <div className="flex-1">
                  <div className="font-medium">
                    {t(KIND_KEYS[e.kind] ?? e.kind)}
                    {local ? ` · ${local.orderNumber}` : ''}
                    {local?.tableNumber ? ` · ${t('table', 'Masa')} ${local.tableNumber}` : ''}
                    {' · '}
                    {new Date(e.createdAt).toLocaleString()}
                  </div>
                  {e.lastError && <div className="text-xs opacity-80">{e.lastError}</div>}
                </div>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs underline"
                  onClick={() => {
                    if (window.confirm(t('offline.discardConfirm', 'Bu işlem silinsin mi? Geri alınamaz.'))) {
                      discard(e.id);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  {t('offline.discard', 'Sil')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
