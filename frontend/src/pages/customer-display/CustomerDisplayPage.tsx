import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  openCustomerDisplayChannel,
  type CustomerDisplayMessage,
} from '../../features/customerDisplay/customerDisplayChannel';

type View =
  | { kind: 'idle' }
  | { kind: 'cart'; msg: Extract<CustomerDisplayMessage, { type: 'cart' }> }
  | { kind: 'due'; total: string }
  | { kind: 'paid'; total: string };

/** How long the "thank you" screen stays before going back to idle. */
const THANKS_MS = 8000;

/**
 * Customer-facing second screen. Shows the order as it is rung up, the
 * amount due at payment, then a thank-you. Fed by the POS over a
 * BroadcastChannel (see customerDisplayChannel.ts); it has no data of its own.
 */
const CustomerDisplayPage = () => {
  const { t } = useTranslation('pos');
  const [view, setView] = useState<View>({ kind: 'idle' });
  const [brand, setBrand] = useState<string>('');
  const thanksTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const port = openCustomerDisplayChannel();
    const off = port.subscribe((msg) => {
      if (msg.type === 'brand') {
        setBrand(msg.name);
        return;
      }
      if (msg.type === 'hello') return;
      if (thanksTimer.current) {
        clearTimeout(thanksTimer.current);
        thanksTimer.current = null;
      }
      if (msg.type === 'cart') {
        setView(msg.lines.length > 0 ? { kind: 'cart', msg } : { kind: 'idle' });
      } else if (msg.type === 'due') {
        setView({ kind: 'due', total: msg.total });
      } else if (msg.type === 'paid') {
        setView({ kind: 'paid', total: msg.total });
        thanksTimer.current = setTimeout(() => setView({ kind: 'idle' }), THANKS_MS);
      } else if (msg.type === 'idle') {
        setView({ kind: 'idle' });
      }
    });
    port.post({ type: 'hello' });
    return () => {
      off();
      port.close();
      if (thanksTimer.current) clearTimeout(thanksTimer.current);
    };
  }, []);

  return (
    <div
      data-testid="customer-display"
      className="min-h-[100dvh] w-full bg-slate-950 text-white flex flex-col select-none"
    >
      {view.kind === 'idle' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-10 text-center">
          <p className="text-5xl font-bold tracking-tight">{brand || 'HummyTummy'}</p>
          <p className="text-2xl text-slate-400">{t('customerDisplay.welcome')}</p>
        </div>
      )}

      {view.kind === 'cart' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-10 pt-8 pb-4 text-xl text-slate-400">{brand}</div>
          <ul className="flex-1 overflow-y-auto px-10 divide-y divide-slate-800">
            {view.msg.lines.map((l) => (
              <li key={l.key} className="flex items-start justify-between gap-6 py-4">
                <div className="min-w-0">
                  <p className="text-2xl font-medium">
                    <span className="text-slate-400 me-3">{l.quantity}×</span>
                    {l.name}
                  </p>
                  {l.detail && <p className="text-lg text-slate-400 mt-1">{l.detail}</p>}
                </div>
                <p className="text-2xl tabular-nums whitespace-nowrap">{l.lineTotal}</p>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-800 px-10 py-6 space-y-2 bg-slate-900">
            {(view.msg.discount || view.msg.cover || view.msg.service) && (
              <div className="flex justify-between text-xl text-slate-400">
                <span>{t('customerDisplay.subtotal')}</span>
                <span className="tabular-nums">{view.msg.subtotal}</span>
              </div>
            )}
            {view.msg.discount && (
              <div className="flex justify-between text-xl text-emerald-400">
                <span>{t('customerDisplay.discount')}</span>
                <span className="tabular-nums">−{view.msg.discount}</span>
              </div>
            )}
            {view.msg.cover && (
              <div className="flex justify-between text-xl text-slate-400">
                <span>{t('customerDisplay.cover')}</span>
                <span className="tabular-nums">{view.msg.cover}</span>
              </div>
            )}
            {view.msg.service && (
              <div className="flex justify-between text-xl text-slate-400">
                <span>{t('customerDisplay.service')}</span>
                <span className="tabular-nums">{view.msg.service}</span>
              </div>
            )}
            <div className="flex justify-between text-4xl font-bold">
              <span>{t('customerDisplay.total')}</span>
              <span className="tabular-nums" data-testid="customer-display-total">
                {view.msg.total}
              </span>
            </div>
          </div>
        </div>
      )}

      {view.kind === 'due' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-6 p-10 text-center">
          <p className="text-3xl text-slate-300">{t('customerDisplay.amountDue')}</p>
          <p className="text-7xl font-bold tabular-nums" data-testid="customer-display-total">
            {view.total}
          </p>
        </div>
      )}

      {view.kind === 'paid' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-6 p-10 text-center">
          <p className="text-6xl font-bold">{t('customerDisplay.thanks')}</p>
          <p className="text-3xl text-slate-300 tabular-nums">{view.total}</p>
          <p className="text-2xl text-slate-400">{t('customerDisplay.seeYou')}</p>
        </div>
      )}
    </div>
  );
};

export default CustomerDisplayPage;
