import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChefHat, ExternalLink, Plus, Tablet, type LucideIcon } from 'lucide-react';
import Button from '../../components/ui/Button';
import { useAuthStore } from '../../store/authStore';
import { useListDevices, useRetireDevice, type Device } from '../devices/devicesApi';
import ConnectScreenDialog from './ConnectScreenDialog';
import { screenHome, type ScreenKind } from './screensApi';

const ICON: Record<ScreenKind, LucideIcon> = { kds_screen: ChefHat, tablet_waiter: Tablet };

/** The kitchen screens and waiter tablets of a branch: see them, add one, remove one. */
export default function ScreensSection({ branchId }: { branchId: string }) {
  const { data: devices = [], isLoading } = useListDevices({ branchId });
  const [adding, setAdding] = useState<{ kind: ScreenKind; name: string } | null>(null);
  const live = devices.filter((d) => d.status !== 'retired' && d.status !== 'unprovisioned');

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {(['kds_screen', 'tablet_waiter'] as const).map((kind) => (
        <Group
          key={kind}
          kind={kind}
          loading={isLoading}
          screens={live.filter((d) => d.kind === kind)}
          onAdd={(name) => setAdding({ kind, name })}
        />
      ))}
      {adding && (
        <ConnectScreenDialog
          branchId={branchId}
          kind={adding.kind}
          suggestedName={adding.name}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}

function Group({
  kind,
  screens,
  loading,
  onAdd,
}: {
  kind: ScreenKind;
  screens: Device[];
  loading: boolean;
  onAdd: (name: string) => void;
}) {
  const { t } = useTranslation(['branch', 'common']);
  const Icon = ICON[kind];
  const base = t(`branch:screens.kind.${kind}`);
  return (
    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <header className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
          <Icon className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900">{t(`branch:screens.title.${kind}`)}</h2>
          <p className="mt-0.5 text-sm text-slate-600">{t(`branch:screens.about.${kind}`)}</p>
        </div>
      </header>

      <ul className="mt-4 space-y-2">
        {loading && <li className="h-14 animate-pulse rounded-xl bg-slate-100" />}
        {!loading && screens.length === 0 && (
          <li className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-sm text-slate-500">
            {t(`branch:screens.none.${kind}`)}
          </li>
        )}
        {screens.map((s) => (
          <ScreenRow key={s.id} screen={s} fallbackName={base} />
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-4">
        <Button onClick={() => onAdd(screens.length ? `${base} ${screens.length + 1}` : base)}>
          <Plus className="me-1.5 h-4 w-4" aria-hidden />
          {t(`branch:screens.add.${kind}`)}
        </Button>
        <Link
          to={screenHome(kind)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 hover:underline"
        >
          {t('branch:screens.openHere')}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
      {kind === 'tablet_waiter' && (
        <p className="mt-3 border-t border-slate-100 pt-3 text-sm text-slate-600">
          {t('branch:screens.ownPhone')}{' '}
          <Link to="/admin/team" className="font-medium text-primary-700 hover:underline">
            {t('branch:screens.ownPhoneLink')}
          </Link>
        </p>
      )}
    </section>
  );
}

function ScreenRow({ screen, fallbackName }: { screen: Device; fallbackName: string }) {
  const { t, i18n } = useTranslation(['branch', 'common']);
  const retire = useRetireDevice();
  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  const [asking, setAsking] = useState(false);
  const on = screen.status === 'online';
  const name = screen.name || fallbackName;
  const seen = screen.lastSeenAt
    ? new Date(screen.lastSeenAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
    : null;
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${on ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-slate-900">{name}</span>
        <span className={`text-xs ${on ? 'text-emerald-700' : 'text-slate-500'}`}>
          {on ? t('branch:screens.on') : seen ? t('branch:screens.offSince', { at: seen }) : t('branch:screens.off')}
        </span>
      </span>
      {isAdmin &&
        (asking ? (
          <span className="flex items-center gap-1.5">
            <Button size="sm" variant="danger" isLoading={retire.isPending} onClick={() => retire.mutate(screen.id)}>
              {t('branch:screens.removeSure')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t('common:app.cancel')}
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="ghost" aria-label={t('branch:screens.removeNamed', { name })} onClick={() => setAsking(true)}>
            {t('branch:screens.remove')}
          </Button>
        ))}
    </li>
  );
}
