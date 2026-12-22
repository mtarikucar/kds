import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Search } from 'lucide-react';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import type { PublicTable } from '../../types';
import { foldText } from '../../features/qr-menu/dishInfo';
import BottomSheet from './BottomSheet';

interface TableSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTable: (tableId: string) => void;
  // Review C5: REQUIRED. The fetch below interpolates the tenant into
  // /tables/public/:tenantId, and with the prop omitted the dine-in "pick a
  // table" flow dead-ended with an error for every guest.
  tenantId: string;
}

const SEARCH_FROM = 12;

/**
 * "Which table are you at?" One tap answers it and sends the order.
 *
 * Capacity and free/occupied used to be on every tile. The guest is already
 * sitting there: their own table read "occupied" and looked unavailable.
 */
export default function TableSelectionModal({
  isOpen,
  onClose,
  onSelectTable,
  tenantId,
}: TableSelectionModalProps) {
  const { t } = useTranslation('common');
  const [tables, setTables] = useState<PublicTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.get<PublicTable[]>(`/tables/public/${tenantId}`);
      setTables(
        [...response.data].sort((a, b) =>
          a.number.localeCompare(b.number, undefined, { numeric: true }),
        ),
      );
    } catch (err) {
      console.error('Failed to fetch tables:', err);
      setError(getApiErrorMessage(err, t('messages.operationFailed')));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  useEffect(() => {
    if (isOpen) void load();
  }, [isOpen, load]);

  const shown = tables.filter((table) => foldText(table.number).includes(foldText(query)));

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={t('tableSelection.title')}>
      <div className="px-5 pb-6">
        <p className="mb-4 text-base leading-6 text-qr-muted">{t('tableSelection.description')}</p>

        {loading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-8 w-8 animate-spin text-qr-accent" aria-hidden="true" />
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-xl bg-qr-soft p-4 text-base">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-3 h-11 rounded-full bg-qr-primary px-5 font-semibold text-qr-on-primary"
            >
              {t('qrMenu.retry')}
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            {tables.length >= SEARCH_FROM && (
              <div className="mb-4 flex h-12 items-center rounded-full border border-qr-line px-4">
                <Search className="h-5 w-5 shrink-0 text-qr-muted" aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('tableSelection.searchPlaceholder')}
                  aria-label={t('tableSelection.searchPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-qr-muted"
                />
              </div>
            )}
            {shown.length === 0 ? (
              <p className="py-8 text-center text-base text-qr-muted">
                {t('tableSelection.noTablesAvailable')}
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {shown.map((table) => (
                  <button
                    key={table.id}
                    type="button"
                    onClick={() => onSelectTable(table.id)}
                    className="min-h-14 break-words rounded-xl border border-qr-line px-2 py-3 text-lg font-bold active:bg-qr-soft"
                  >
                    {table.number}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
