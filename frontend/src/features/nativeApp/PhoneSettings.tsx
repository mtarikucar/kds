import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { Switch } from '../../components/ui/switch';
import { SAMPLE_RECEIPT } from '../devices/sampleReceipt';
import { BrowserPrint } from '../../lib/browserPrint';
import { nativePlatform } from '../../lib/native/platform';
import type { NativePrinter } from '../../lib/native/plugins';
import { savedPrinter, savePrinter, type PhonePrinter } from '../../lib/native/printer';
import { useUiStore } from '../../store/uiStore';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';
import { allowPush, PUSH_KINDS, setMuted, usePush, type PushKind } from './push';

/** Settings of this one phone: which notifications it gets, where it prints. */
export default function PhoneSettings() {
  return (
    <>
      <PushSettings />
      <PrinterSettings />
    </>
  );
}

/** Nobody is offered a switch for something they never receive. */
const KINDS_OF: Record<string, PushKind[]> = {
  [UserRole.ADMIN]: ['order', 'call', 'notice'],
  [UserRole.MANAGER]: ['order', 'call', 'notice'],
  [UserRole.WAITER]: ['order', 'call'],
  [UserRole.KITCHEN]: ['kitchen'],
  [UserRole.COURIER]: ['delivery'],
};

const card = 'space-y-4 rounded-2xl bg-white p-4 shadow-card sm:p-6';

function PushSettings() {
  const { t } = useTranslation('mobile');
  const { status, muted } = usePush();
  const role = useAuthStore((s) => s.user?.role) ?? '';
  if (status === 'off') return null;
  return (
    <section className={card}>
      <h2 className="text-lg font-semibold text-slate-900">{t('push.settingsTitle')}</h2>
      {status === 'ask' && (
        <>
          <p className="text-sm text-slate-600">{t('push.askBody')}</p>
          <Button onClick={() => void allowPush()}>{t('push.allow')}</Button>
        </>
      )}
      {status === 'denied' && <p className="text-sm text-slate-600">{t('push.denied')}</p>}
      {status === 'on' &&
        PUSH_KINDS.filter((k) => (KINDS_OF[role] ?? []).includes(k)).map((kind) => (
          <label key={kind} className="flex min-h-11 items-center justify-between gap-4 text-slate-900">
            {t(`push.kinds.${kind}`)}
            <Switch
              checked={!muted.includes(kind)}
              onCheckedChange={(on: boolean) =>
                void setMuted(kind, !on).catch(() => toast.error(t('push.saveFailed')))
              }
            />
          </label>
        ))}
    </section>
  );
}

const HOST = /^(\d{1,3}(\.\d{1,3}){3}|[a-z0-9][a-z0-9.-]*)$/i;

export function PrinterSettings() {
  const { t } = useTranslation('mobile');
  const [printer, setPrinter] = useState<PhonePrinter | null>(savedPrinter);
  const [host, setHost] = useState('');
  const [found, setFound] = useState<NativePrinter[] | null>(null);
  const [busy, setBusy] = useState(false);
  const receipts = useUiStore((s) => s.browserPrintReceipts);
  const kitchen = useUiStore((s) => s.browserPrintKitchen);
  const width = useUiStore((s) => s.browserPaperWidth);
  const set = useUiStore((s) => s.setBrowserPrint);

  const choose = (next: PhonePrinter | null) => {
    savePrinter(next);
    setPrinter(next);
    // Whoever connects a printer wants receipts from it.
    set(next ? { browserPrintReceipts: true } : { browserPrintReceipts: false, browserPrintKitchen: false });
  };

  const addNetwork = () => {
    const [name, port] = host.trim().split(':');
    if (!HOST.test(name)) {
      toast.error(t('printer.badAddress'));
      return;
    }
    choose({ kind: 'network', host: name, port: Number(port) || 9100 });
  };

  const search = async () => {
    setBusy(true);
    try {
      const { Hummy } = await import('../../lib/native/plugins');
      setFound((await Hummy.listPrinters()).printers);
    } catch {
      toast.error(t('printer.bluetoothOff'));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      await BrowserPrint.printReceipt(SAMPLE_RECEIPT, width);
    } catch {
      toast.error(t('printer.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={card}>
      <div>
        <h2 className="text-lg font-semibold text-slate-900">{t('printer.title')}</h2>
        <p className="mt-1 text-sm text-slate-600">{t('printer.hint')}</p>
      </div>

      {printer ? (
        <>
          <p className="font-medium text-slate-900">
            {printer.kind === 'network' ? `${printer.host}:${printer.port}` : printer.name}
          </p>
          <label className="flex min-h-11 items-center justify-between gap-4">
            {t('printer.receipts')}
            <Switch checked={receipts} onCheckedChange={(v: boolean) => set({ browserPrintReceipts: v })} />
          </label>
          <label className="flex min-h-11 items-center justify-between gap-4">
            <span>
              {t('printer.kitchen')}
              <span className="block text-sm text-slate-500">{t('printer.kitchenHint')}</span>
            </span>
            <Switch checked={kitchen} onCheckedChange={(v: boolean) => set({ browserPrintKitchen: v })} />
          </label>
          <div className="flex items-center gap-2">
            <span className="flex-1">{t('printer.paper')}</span>
            {(['80mm', '58mm'] as const).map((w) => (
              <Button key={w} size="sm" variant={width === w ? 'primary' : 'outline'} onClick={() => set({ browserPaperWidth: w })}>
                {w}
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button className="flex-1" isLoading={busy} onClick={() => void test()}>
              {t('printer.test')}
            </Button>
            <Button variant="outline" onClick={() => choose(null)}>
              {t('printer.remove')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label={t('printer.address')}
                placeholder="192.168.1.50"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </div>
            <Button onClick={addNetwork} disabled={!host.trim()}>
              {t('printer.connect')}
            </Button>
          </div>
          {nativePlatform() === 'android' && (
            <>
              <Button variant="outline" className="w-full" isLoading={busy} onClick={() => void search()}>
                {t('printer.bluetooth')}
              </Button>
              {found?.length === 0 && <p className="text-sm text-slate-600">{t('printer.noneFound')}</p>}
              {found?.map((p) => (
                <button
                  key={p.address}
                  type="button"
                  onClick={() => choose({ kind: 'bluetooth', address: p.address, name: p.builtIn ? t('printer.builtIn') : p.name })}
                  className="flex min-h-11 w-full items-center rounded-btn border border-slate-200 px-4 text-start hover:bg-slate-50"
                >
                  {p.builtIn ? t('printer.builtIn') : p.name}
                </button>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
