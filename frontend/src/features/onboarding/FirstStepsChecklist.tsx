import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';
import { CheckCircle2, Circle, X } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useSetupProgress, type SetupProgress } from './setupApi';
import SupportPanel from '../support/SupportPanel';

const qrSeenKey = (tenantId: string) => `ht.firstSteps.qrSeen.${tenantId}`;
const hiddenKey = (tenantId: string) => `ht.firstSteps.hidden.${tenantId}`;

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function writeFlag(key: string) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    /* private mode: the flag just won't stick */
  }
}

/** Which of the first steps are done; the order is the order on the card. */
function firstStepsDone(p: SetupProgress, qrSeen: boolean) {
  return { menu: p.products >= 3, tables: p.tables > 0, order: p.orders > 0, qr: qrSeen, team: p.staff > 0 };
}

/** How far the first steps have come; null once there is nothing to show. */
export function useFirstStepsCount(): { done: number; total: number } | null {
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const { data: p } = useSetupProgress();
  if (!p || !tenantId || readFlag(hiddenKey(tenantId))) return null;
  const all = Object.values(firstStepsDone(p, readFlag(qrSeenKey(tenantId))));
  const done = all.filter(Boolean).length;
  return done === all.length ? null : { done, total: all.length };
}

/**
 * "First steps" — the path from an empty account to a working restaurant:
 * menu → tables → test order → see the QR menu on your phone → invite the
 * team. Every item is checked from real data (GET /onboarding/progress),
 * except "open the QR menu", which is remembered on this device once the
 * owner opens it. Hardware and paid add-ons deliberately live elsewhere
 * (the "grow your business" list); they are not needed to take an order.
 */
export default function FirstStepsChecklist() {
  const { t } = useTranslation('common');
  const tenantId = useAuthStore((s) => s.user?.tenantId) ?? '';
  const { data: p } = useSetupProgress();
  const [qrSeen, setQrSeen] = useState(() => (tenantId ? readFlag(qrSeenKey(tenantId)) : false));
  const [hidden, setHidden] = useState(() => (tenantId ? readFlag(hiddenKey(tenantId)) : false));
  const [showQr, setShowQr] = useState(false);

  if (!p || !tenantId || hidden) return null;

  const qrUrl = `${window.location.origin}/qr-menu/${tenantId}`;
  const done = firstStepsDone(p, qrSeen);
  const items = [
    {
      key: 'menu',
      done: done.menu,
      label: t('firstSteps.menu', 'Add at least 3 items to your menu'),
      hint: p.products > 0 ? t('firstSteps.menuCount', { count: p.products, defaultValue: '{{count}} items so far' }) : undefined,
      cta: p.products === 0 ? { to: '/setup', label: t('firstSteps.menuCtaSetup', 'Quick setup') } : { to: '/admin/menu', label: t('firstSteps.menuCta', 'Open menu') },
    },
    {
      key: 'tables',
      done: done.tables,
      label: t('firstSteps.tables', 'Add your tables (QR codes are created automatically)'),
      cta: { to: '/admin/tables', label: t('firstSteps.tablesCta', 'Add tables') },
    },
    {
      key: 'order',
      done: done.order,
      label: t('firstSteps.order', 'Place a test order and see it on the kitchen screen'),
      cta: { to: '/pos?coach=1', label: t('firstSteps.orderCta', 'Open POS') },
    },
    {
      key: 'qr',
      done: done.qr,
      label: t('firstSteps.qr', 'Open your QR menu on your phone'),
      action: () => setShowQr((s) => !s),
      actionLabel: t('firstSteps.qrCta', 'Show QR'),
    },
    {
      key: 'team',
      done: done.team,
      label: t('firstSteps.team', 'Add your staff (waiter, kitchen)'),
      cta: { to: '/admin/team', label: t('firstSteps.teamCta', 'Add staff') },
    },
  ];

  const doneCount = items.filter((i) => i.done).length;
  if (doneCount === items.length) return null;
  const pct = Math.round((doneCount / items.length) * 100);
  const next = items.find((i) => !i.done);

  const markQrSeen = () => {
    writeFlag(qrSeenKey(tenantId));
    setQrSeen(true);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex flex-col gap-5 lg:flex-row">
        <div className="flex-1">
          <header className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{t('firstSteps.title', 'First steps')}</h2>
              <p className="text-sm text-slate-600">
                {t('firstSteps.progress', { done: doneCount, total: items.length, defaultValue: '{{done}} of {{total}} done' })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                writeFlag(hiddenKey(tenantId));
                setHidden(true);
              }}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={t('firstSteps.hide', 'Hide')}
              title={t('firstSteps.hide', 'Hide')}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </header>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-primary-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <ul className="mt-4 space-y-2">
            {items.map((item) => {
              const isNext = item === next;
              return (
                <li
                  key={item.key}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${isNext ? 'bg-primary-50 ring-1 ring-primary-200' : ''}`}
                >
                  {item.done ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600" aria-hidden />
                  ) : (
                    <Circle className="h-5 w-5 shrink-0 text-slate-300" aria-hidden />
                  )}
                  <span className="flex-1 text-sm">
                    <span className={item.done ? 'text-slate-400 line-through' : 'font-medium text-slate-900'}>{item.label}</span>
                    {item.hint && !item.done && <span className="block text-xs text-slate-500">{item.hint}</span>}
                  </span>
                  {!item.done && item.cta && (
                    <Link
                      to={item.cta.to}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium ${
                        isNext ? 'bg-primary-600 text-white hover:bg-primary-700' : 'text-primary-700 hover:bg-primary-50'
                      }`}
                    >
                      {item.cta.label}
                    </Link>
                  )}
                  {!item.done && item.action && (
                    <button
                      type="button"
                      onClick={item.action}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium ${
                        isNext ? 'bg-primary-600 text-white hover:bg-primary-700' : 'text-primary-700 hover:bg-primary-50'
                      }`}
                    >
                      {item.actionLabel}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {showQr && !qrSeen && (
            <div className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 sm:flex-row">
              <div className="rounded-lg bg-white p-2">
                <QRCode value={qrUrl} size={128} />
              </div>
              <div className="flex-1 text-sm text-slate-700">
                <p>{t('firstSteps.qrHelp', 'Scan this with your phone camera. This is what your guests will see at the table.')}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <a
                    href={qrUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={markQrSeen}
                    className="text-primary-700 underline"
                  >
                    {t('firstSteps.qrOpen', 'Open here instead')}
                  </a>
                  <button type="button" onClick={markQrSeen} className="text-slate-600 underline">
                    {t('firstSteps.qrDone', 'I opened it')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="lg:w-72 lg:border-l lg:border-slate-100 lg:pl-5">
          <p className="mb-1 text-sm font-semibold text-slate-900">{t('support.title', 'Set it up together with us')}</p>
          <p className="mb-2 text-xs text-slate-500">{t('support.subtitle', 'A real person helps you on the phone, free of charge.')}</p>
          <SupportPanel context="panel ilk adımlar kartı" compact />
        </div>
      </div>
    </section>
  );
}
