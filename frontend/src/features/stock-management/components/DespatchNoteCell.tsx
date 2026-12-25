import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import Input from '../../../components/ui/Input';
import Modal from '../../../components/ui/Modal';
import { useSubscription } from '../../../contexts/SubscriptionContext';
import { getApiErrorMessage } from '../../../lib/api-error';
import { useBranchScopeStore } from '../../../store/branchScopeStore';
import { useSendDespatchNote, type StockTransfer } from '../purchasingApi';

/** A transfer's e-İrsaliye: where it stands, and the button that sends it. */
export default function DespatchNoteCell({ transfer }: { transfer: StockTransfer }) {
  const { t } = useTranslation('stock');
  const { hasIntegration } = useSubscription();
  const branchId = useBranchScopeStore((s) => s.branchId);
  const [open, setOpen] = useState(false);

  const note = transfer.despatchNote;
  if (note?.externalStatus === 'SYNCED') return <span>{note.documentNumber}</span>;
  if (note?.externalStatus === 'SYNCING') {
    return <span className="text-slate-500">{t('despatch.sending')}</span>;
  }
  const canSend =
    hasIntegration('fiscal') &&
    transfer.fromBranchId === branchId &&
    transfer.status !== 'CANCELLED';
  return (
    <>
      {note?.externalStatus === 'FAILED' && (
        <p className="break-words text-xs text-rose-600">
          {t('despatch.failed', { reason: note.syncError })}
        </p>
      )}
      {canSend ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-11 text-indigo-600 hover:underline"
        >
          {t('despatch.open')}
        </button>
      ) : (
        !note && '—'
      )}
      {open && <DespatchForm transfer={transfer} onClose={() => setOpen(false)} />}
    </>
  );
}

const PLATE = /^(0[1-9]|[1-7]\d|8[01])[A-Z]+\d+$/;

function DespatchForm({
  transfer,
  onClose,
}: {
  transfer: StockTransfer;
  onClose: () => void;
}) {
  const { t } = useTranslation('stock');
  const send = useSendDespatchNote();
  const [by, setBy] = useState<'driver' | 'carrier'>('driver');
  const [form, setForm] = useState({
    plate: '',
    driverFirstName: '',
    driverLastName: '',
    driverNationalId: '',
    carrierName: '',
    carrierTaxId: '',
  });
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const plate = form.plate.replace(/\s+/g, '').toUpperCase();
  const valid =
    PLATE.test(plate) &&
    (by === 'driver'
      ? !!form.driverFirstName.trim() &&
        !!form.driverLastName.trim() &&
        /^\d{11}$/.test(form.driverNationalId.trim())
      : !!form.carrierName.trim() && /^\d{10,11}$/.test(form.carrierTaxId.trim()));

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!valid || send.isPending) return;
    send.mutate(
      {
        id: transfer.id,
        plate,
        ...(by === 'driver'
          ? {
              driverFirstName: form.driverFirstName.trim(),
              driverLastName: form.driverLastName.trim(),
              driverNationalId: form.driverNationalId.trim(),
            }
          : {
              carrierName: form.carrierName.trim(),
              carrierTaxId: form.carrierTaxId.trim(),
            }),
      },
      {
        onSuccess: (note) => {
          if (note.externalStatus === 'FAILED') {
            toast.error(t('despatch.failed', { reason: note.syncError }));
            return;
          }
          toast.success(t('despatch.sent', { number: note.documentNumber }));
          onClose();
        },
        onError: (e) =>
          toast.error(getApiErrorMessage(e, t('vendorBills.actionError'))),
      }
    );
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('despatch.title', { number: transfer.transferNumber })}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-sm text-slate-500">{t('despatch.about')}</p>
        <Input
          label={t('despatch.plate')}
          placeholder="42 ABC 123"
          maxLength={15}
          {...field('plate')}
        />
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">
            {t('despatch.by')}
          </legend>
          <div className="flex flex-wrap gap-x-6">
            {(['driver', 'carrier'] as const).map((who) => (
              <label key={who} className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="despatch-by"
                  checked={by === who}
                  onChange={() => setBy(who)}
                />
                {t(who === 'driver' ? 'despatch.byDriver' : 'despatch.byCarrier')}
              </label>
            ))}
          </div>
        </fieldset>
        {by === 'driver' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('despatch.firstName')} maxLength={60} {...field('driverFirstName')} />
            <Input label={t('despatch.lastName')} maxLength={60} {...field('driverLastName')} />
            <div className="sm:col-span-2">
              <Input
                label={t('despatch.nationalId')}
                inputMode="numeric"
                maxLength={11}
                autoComplete="off"
                {...field('driverNationalId')}
              />
              <p className="mt-1 text-xs text-slate-500">{t('despatch.nationalIdHint')}</p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('despatch.carrierName')} maxLength={150} {...field('carrierName')} />
            <Input
              label={t('despatch.carrierTaxId')}
              inputMode="numeric"
              maxLength={11}
              {...field('carrierTaxId')}
            />
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!valid || send.isPending}
            className="btn-main min-h-11 px-5 text-sm disabled:opacity-50"
          >
            {t('despatch.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
