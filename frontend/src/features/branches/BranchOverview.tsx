import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Banknote,
  Check,
  ChevronRight,
  Clock3,
  LayoutGrid,
  MapPin,
  MapPinned,
  Phone,
  Receipt,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Button from '../../components/ui/Button';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useAuthStore } from '../../store/authStore';
import { useBranchSummary, type Branch } from './branchesApi';
import { addressLine, addressOf } from './branchInfo';

interface Props {
  branch: Branch;
  /** The branch (or the restaurant, for the main one) stands on the map. */
  onMap: boolean;
  onEdit: () => void;
  onPlace: () => void;
  onScreens: () => void;
  /** Opens a page of the panel for this branch. */
  go: (path: string) => void;
}

/** First tab of a branch: how today goes, what is still missing, where it is. */
export default function BranchOverview({ branch, onMap, onEdit, onPlace, onScreens, go }: Props) {
  const { t } = useTranslation(['branch', 'common']);
  const money = useFormatCurrency();
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const { data: s, isError } = useBranchSummary(branch.id);
  const address = addressOf(branch);
  const where = addressLine(address);

  const steps = s
    ? [
        { key: 'tables', done: s.tables.total > 0, act: () => go('/admin/tables') },
        { key: 'team', done: s.staff > 0, act: () => go('/admin/team') },
        { key: 'kitchen', done: s.kitchenScreens.total > 0, act: onScreens },
        ...(isAdmin
          ? [
              { key: 'address', done: !!where, act: onEdit },
              { key: 'map', done: onMap, act: onPlace },
            ]
          : []),
      ]
    : [];

  return (
    <div className="space-y-5">
      {isError ? (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{t('branch:overview.failed')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile icon={Banknote} label={t('branch:overview.sales')} value={s && money(s.today.sales)}>
            {s && t('branch:overview.paidOrders', { count: s.today.orders })}
          </Tile>
          <Tile icon={Receipt} label={t('branch:overview.open')} value={s && s.today.openOrders} onClick={() => go('/pos')}>
            {t('branch:overview.toPos')}
          </Tile>
          <Tile icon={LayoutGrid} label={t('branch:overview.tables')} value={s && s.tables.total} onClick={() => go('/admin/tables')}>
            {s && t('branch:overview.occupied', { count: s.tables.occupied })}
          </Tile>
          <Tile icon={Users} label={t('branch:overview.team')} value={s && s.staff} onClick={() => go('/admin/team')}>
            {t('branch:overview.toTeam')}
          </Tile>
        </div>
      )}

      <Setup branchId={branch.id} steps={steps} />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-slate-900">{t('branch:info.title')}</h2>
          {isAdmin && (
            <Button size="sm" variant="secondary" onClick={onEdit}>
              {t('branch:info.edit')}
            </Button>
          )}
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Fact icon={MapPin} label={t('branch:info.address')}>
            {where || <Missing />}
          </Fact>
          <Fact icon={Phone} label={t('branch:info.phone')}>
            {address.phone ? <span dir="ltr">{address.phone}</span> : <Missing />}
          </Fact>
          <Fact icon={MapPinned} label={t('branch:info.map')}>
            {onMap ? t('branch:info.onMap') : <Missing />}
            {isAdmin && (
              <button type="button" onClick={onPlace} className="ms-2 font-medium text-primary-700 hover:underline">
                {t(onMap ? 'branch:info.moveMap' : 'branch:info.setMap')}
              </button>
            )}
          </Fact>
          <Fact icon={Clock3} label={t('branch:info.timezone')}>
            {branch.timezone.replace(/_/g, ' ')}
          </Fact>
        </dl>
      </section>
    </div>
  );
}

function Missing() {
  const { t } = useTranslation('branch');
  return <span className="text-slate-400">{t('info.missing')}</span>;
}

function Fact({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
      </div>
    </div>
  );
}

function Tile({
  icon: Icon,
  label,
  value,
  onClick,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value?: string | number;
  onClick?: () => void;
  children: ReactNode;
}) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-sm text-slate-600">
        <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <span className="truncate">{label}</span>
      </span>
      <span className="mt-1.5 block truncate text-2xl font-semibold tabular-nums text-slate-900">
        {value ?? <span className="inline-block h-6 w-16 animate-pulse rounded bg-slate-100 align-middle" />}
      </span>
      <span className={`mt-0.5 block truncate text-xs ${onClick ? 'text-primary-700' : 'text-slate-500'}`}>{children}</span>
    </>
  );
  const box = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 text-start';
  return onClick ? (
    <button type="button" onClick={onClick} className={`${box} transition-colors hover:border-primary-300`}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
}

const hiddenKey = (branchId: string) => `ht.branchSetup.hidden.${branchId}`;

/** What a branch needs before it can work. Gone once it is all there, or once told to go. */
function Setup({ branchId, steps }: { branchId: string; steps: { key: string; done: boolean; act: () => void }[] }) {
  const { t } = useTranslation('branch');
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(hiddenKey(branchId)) === '1';
    } catch {
      return false;
    }
  });
  const done = steps.filter((x) => x.done).length;
  if (hidden || done === steps.length) return null;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold text-slate-900">
          {t('setup.title')}{' '}
          <span className="text-sm font-normal tabular-nums text-slate-500">
            {done}/{steps.length}
          </span>
        </h2>
        <button
          type="button"
          className="text-sm text-slate-500 hover:text-slate-800 hover:underline"
          onClick={() => {
            try {
              localStorage.setItem(hiddenKey(branchId), '1');
            } catch {
              /* it will be back next time */
            }
            setHidden(true);
          }}
        >
          {t('setup.hide')}
        </button>
      </div>
      <ul className="mt-3 divide-y divide-slate-100">
        {steps.map((x) => (
          <li key={x.key}>
            {x.done ? (
              <span className="flex items-center gap-3 py-2.5 text-sm text-slate-500">
                <Check className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
                {t(`setup.done.${x.key}`)}
              </span>
            ) : (
              <button type="button" onClick={x.act} className="group flex w-full items-center gap-3 py-2.5 text-start">
                <span className="h-5 w-5 shrink-0 rounded-full border-2 border-slate-300" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900 group-hover:text-primary-700">
                    {t(`setup.todo.${x.key}`)}
                  </span>
                  <span className="block text-xs text-slate-500">{t(`setup.why.${x.key}`)}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 rtl:rotate-180" aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
