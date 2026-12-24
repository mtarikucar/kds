import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';
import { CheckCircle2, Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import { useCreateDeviceSlot, useListDevices, type Device } from '../devices/devicesApi';
import { screenAddress, screenHome, type ScreenKind } from './screensApi';

interface Props {
  branchId: string;
  kind: ScreenKind;
  /** Name to start with, e.g. "Mutfak ekranı 2". */
  suggestedName: string;
  onClose: () => void;
}

/** Walks the owner from "I have a tablet" to a screen that says it is connected. */
export default function ConnectScreenDialog({ branchId, kind, suggestedName, onClose }: Props) {
  const { t } = useTranslation(['branch', 'common']);
  const [name, setName] = useState(suggestedName);
  const [slot, setSlot] = useState<Device | null>(null);
  const create = useCreateDeviceSlot();
  // While the code is up, look every few seconds whether it has been used.
  const { data: devices = [] } = useListDevices({ branchId }, { every: slot ? 3000 : undefined });
  const now = slot && devices.find((d) => d.id === slot.id);
  const connected = !!now && now.status !== 'unprovisioned';

  const getCode = () =>
    create.mutate({ kind, branchId, name: name.trim() || suggestedName }, { onSuccess: setSlot });

  return (
    <Modal isOpen onClose={onClose} title={t(`branch:connect.title.${kind}`)} size="lg">
      {!slot ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            getCode();
          }}
        >
          <p className="text-sm text-slate-600">{t(`branch:connect.intro.${kind}`)}</p>
          <div className="mt-4">
            <Input label={t('branch:connect.name')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <Link to={screenHome(kind)} className="text-sm font-medium text-primary-700 hover:underline">
              {t('branch:connect.here')}
            </Link>
            <Button type="submit" isLoading={create.isPending}>
              {t('branch:connect.getCode')}
            </Button>
          </div>
        </form>
      ) : connected ? (
        <div className="flex flex-col items-center py-4 text-center" role="status">
          <CheckCircle2 className="h-14 w-14 text-emerald-600" aria-hidden />
          <h3 className="mt-3 text-xl font-semibold text-slate-900">
            {t('branch:connect.done', { name: slot.name ?? name })}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-slate-600">{t(`branch:connect.doneHint.${kind}`)}</p>
          <Button className="mt-5" onClick={onClose}>
            {t('branch:connect.close')}
          </Button>
        </div>
      ) : (
        <CodeSteps slot={slot} onNewCode={getCode} renewing={create.isPending} />
      )}
    </Modal>
  );
}

function CodeSteps({ slot, onNewCode, renewing }: { slot: Device; onNewCode: () => void; renewing: boolean }) {
  const { t } = useTranslation(['branch', 'common']);
  const left = useSecondsLeft(slot.pairCodeExpiresAt);
  const code = slot.pairCode ?? '';
  const address = screenAddress();

  if (left <= 0) {
    return (
      <div className="py-4 text-center">
        <p className="text-slate-700">{t('branch:connect.expired')}</p>
        <Button className="mt-4" onClick={onNewCode} isLoading={renewing}>
          {t('branch:connect.newCode')}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid items-start gap-6 sm:grid-cols-[auto_1fr]">
      <div className="mx-auto rounded-xl border border-slate-200 bg-white p-3" dir="ltr">
        <QRCode value={screenAddress(code)} size={168} />
      </div>
      <div>
        <ol className="list-decimal space-y-2.5 ps-5 text-sm text-slate-700 marker:font-semibold">
          <li>{t('branch:connect.step1')}</li>
          <li>
            {t('branch:connect.step2')}
            <button
              type="button"
              dir="ltr"
              onClick={() => {
                void navigator.clipboard?.writeText(address).then(() => toast.success(t('branch:connect.copied')));
              }}
              className="mt-1 flex max-w-full items-center gap-2 rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-xs text-slate-800 hover:bg-slate-200"
            >
              <span className="truncate">{address.replace(/^https?:\/\//, '')}</span>
              <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </button>
          </li>
          <li>
            {t('branch:connect.step3')}
            <span dir="ltr" className="mt-1 block font-mono text-3xl font-bold tracking-[.2em] text-slate-900" data-testid="screen-code">
              {code}
            </span>
          </li>
        </ol>
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-500" role="status">
          <Loader2 className="h-4 w-4 animate-spin text-primary-600" aria-hidden />
          {t('branch:connect.waiting', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })}
        </p>
      </div>
    </div>
  );
}

function useSecondsLeft(until?: string | null): number {
  const read = () => (until ? Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000)) : 0);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return read();
}
