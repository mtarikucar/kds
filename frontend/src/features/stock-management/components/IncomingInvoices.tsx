import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { EmptyState } from '../../../components/ui/EmptyState';
import Modal from '../../../components/ui/Modal';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import { getApiErrorMessage } from '../../../lib/api-error';
import {
  useImportIncomingInvoice,
  useIncomingInvoiceLines,
  useIncomingInvoices,
  type IncomingInvoice,
} from '../purchasingApi';

/** e-Faturas suppliers sent lately, each one a tap away from being a bill. */
export default function IncomingInvoices({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('stock');
  const { data, isLoading, error, refetch } = useIncomingInvoices();
  const take = useImportIncomingInvoice();
  const [openUuid, setOpenUuid] = useState<string | null>(null);

  return (
    <Modal isOpen onClose={onClose} title={t('vendorBills.inbox.open')} size="lg">
      <p className="mb-4 text-sm text-slate-500">{t('vendorBills.inbox.about')}</p>
      {isLoading ? (
        <p className="py-8 text-center text-slate-400">{t('common.loading')}</p>
      ) : error ? (
        <div className="py-6 text-center">
          <p className="text-sm text-rose-600">
            {getApiErrorMessage(error, t('vendorBills.inbox.loadError'))}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-2 min-h-11 text-sm text-indigo-600 hover:underline"
          >
            {t('vendorBills.retry')}
          </button>
        </div>
      ) : !data?.invoices.length ? (
        <EmptyState title={t('vendorBills.inbox.empty')} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {data.invoices.map((invoice) => (
            <li key={invoice.uuid} className="py-3">
              <Row
                invoice={invoice}
                open={openUuid === invoice.uuid}
                onToggle={() =>
                  setOpenUuid((cur) => (cur === invoice.uuid ? null : invoice.uuid))
                }
                busy={take.isPending}
                onTake={() =>
                  take.mutate(invoice.uuid, {
                    onSuccess: () => toast.success(t('vendorBills.inbox.saved')),
                    onError: (e) =>
                      toast.error(getApiErrorMessage(e, t('vendorBills.actionError'))),
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}
      {data?.truncated && (
        <p className="mt-3 text-xs text-slate-500">{t('vendorBills.inbox.truncated')}</p>
      )}
    </Modal>
  );
}

function Row({
  invoice,
  open,
  onToggle,
  busy,
  onTake,
}: {
  invoice: IncomingInvoice;
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  onTake: () => void;
}) {
  const { t } = useTranslation('stock');
  const fmt = useFormatCurrency();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900">
            {invoice.senderName || invoice.senderTaxId}
          </p>
          <p className="text-xs text-slate-500">
            {invoice.invoiceNumber}, {new Date(invoice.issueDate).toLocaleDateString()}
          </p>
        </div>
        <span className="tabular-nums text-sm">
          {invoice.currency === 'TRY'
            ? fmt(invoice.total)
            : `${invoice.total} ${invoice.currency}`}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="min-h-11 text-sm text-indigo-600 hover:underline"
        >
          {t('vendorBills.inbox.show')}
        </button>
        {invoice.imported ? (
          <span className="text-sm text-emerald-700">{t('vendorBills.inbox.taken')}</span>
        ) : invoice.blockedBy ? (
          <span className="text-sm text-slate-500">
            {t(`vendorBills.inbox.blocked.${invoice.blockedBy}`)}
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={onTake}
            className="btn-main min-h-11 px-4 text-sm disabled:opacity-50"
          >
            {t('vendorBills.inbox.take')}
          </button>
        )}
      </div>
      {open && <Lines uuid={invoice.uuid} />}
    </>
  );
}

function Lines({ uuid }: { uuid: string }) {
  const { t } = useTranslation('stock');
  const { data, error } = useIncomingInvoiceLines(uuid);
  if (error) {
    return (
      <p className="py-2 text-sm text-rose-600">
        {getApiErrorMessage(error, t('vendorBills.inbox.loadError'))}
      </p>
    );
  }
  if (!data) return <p className="py-2 text-sm text-slate-400">{t('common.loading')}</p>;
  const plain = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return (
    <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      {data.map((line, i) => (
        <li key={i} className="flex justify-between gap-3">
          <span className="min-w-0">{line.name}</span>
          <span className="shrink-0 tabular-nums text-slate-600">
            {plain(line.quantity)} × {plain(line.unitPrice)}
            {line.taxRate != null && `, ${t('vendorBills.returns.taxRate')} %${line.taxRate}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
