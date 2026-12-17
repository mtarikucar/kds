import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { KeyRound, ShieldCheck, ScrollText } from 'lucide-react';
import Button from '../../components/ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import {
  ORDER_AUDIT_TYPES,
  ORDER_PERMISSIONS,
  useMyOrderControls,
  useOrderAuditEvents,
  useSetApprovalPin,
  useSetStaffPermissions,
  useStaffPermissions,
  type StaffPermissions,
} from './orderControlsApi';

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Ekip > "Yetki ve kayıtlar": the manager approval PIN, per-person rights for
 * indirim / iptal / kalem silme / ikram, and the log of who did what.
 */
export default function OrderControlsTab({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="space-y-6">
      <ApprovalPinCard />
      {isAdmin && <StaffPermissionsCard />}
      <AuditLogCard />
    </div>
  );
}

function ApprovalPinCard() {
  const { t } = useTranslation('personnel');
  const { data: me } = useMyOrderControls();
  const setPin = useSetApprovalPin();
  const [pin, setPinValue] = useState('');
  if (!me?.canSetApprovalPin) return null;

  const save = (value: string | null) =>
    setPin.mutate(value, {
      onSuccess: () => {
        setPinValue('');
        toast.success(value ? t('controls.pinSaved') : t('controls.pinCleared'));
      },
      onError: (e) => toast.error(getApiErrorMessage(e, t('controls.saveFailed'))),
    });

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-2 flex items-center gap-2">
        <KeyRound className="h-5 w-5 text-primary-600" />
        <h2 className="font-semibold text-slate-900">{t('controls.pinTitle')}</h2>
      </div>
      <p className="mb-3 text-sm text-slate-600">{t('controls.pinHelp')}</p>
      <p className="mb-3 text-sm">
        {me.hasApprovalPin ? (
          <span className="text-emerald-700">{t('controls.pinIsSet')}</span>
        ) : (
          <span className="text-amber-700">{t('controls.pinNotSet')}</span>
        )}
      </p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^\d{4,8}$/.test(pin)) save(pin);
        }}
      >
        <input
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          aria-label={t('controls.newPin')}
          placeholder={t('controls.newPin')}
          className="w-40 rounded-lg border border-slate-300 px-3 py-2 text-center tracking-widest"
          value={pin}
          maxLength={8}
          onChange={(e) => setPinValue(e.target.value.replace(/\D/g, ''))}
        />
        <Button type="submit" disabled={!/^\d{4,8}$/.test(pin) || setPin.isPending}>
          {t('controls.savePin')}
        </Button>
        {me.hasApprovalPin && (
          <Button
            type="button"
            variant="outline"
            disabled={setPin.isPending}
            onClick={() => save(null)}
          >
            {t('controls.clearPin')}
          </Button>
        )}
      </form>
    </section>
  );
}

function StaffPermissionsCard() {
  const { t } = useTranslation(['personnel', 'pos']);
  const { data: staff = [], isLoading } = useStaffPermissions(true);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-2 flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-primary-600" />
        <h2 className="font-semibold text-slate-900">{t('controls.permTitle')}</h2>
      </div>
      <p className="mb-4 text-sm text-slate-600">{t('controls.permHelp')}</p>
      {isLoading ? (
        <p className="text-sm text-slate-500">…</p>
      ) : staff.length === 0 ? (
        <p className="text-sm text-slate-500">{t('controls.noStaff')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2 pr-4 font-medium">{t('controls.person')}</th>
                {ORDER_PERMISSIONS.map((p) => (
                  <th key={p} className="px-2 py-2 text-center font-medium">
                    {t(`pos:orderControls.actions.${p}`)}
                  </th>
                ))}
                <th className="px-2 py-2 font-medium">{t('controls.maxDiscount')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {staff.map((u) => (
                <StaffRow key={u.id} user={u} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function StaffRow({ user }: { user: StaffPermissions }) {
  const { t } = useTranslation('personnel');
  const save = useSetStaffPermissions();
  const [perms, setPerms] = useState<string[]>(user.permissions);
  const [maxDisc, setMaxDisc] = useState<string>(
    user.maxDiscountPercent == null ? '' : String(user.maxDiscountPercent),
  );
  useEffect(() => {
    setPerms(user.permissions);
    setMaxDisc(user.maxDiscountPercent == null ? '' : String(user.maxDiscountPercent));
  }, [user]);

  const dirty =
    perms.slice().sort().join() !== user.permissions.slice().sort().join() ||
    maxDisc !== (user.maxDiscountPercent == null ? '' : String(user.maxDiscountPercent));

  const toggle = (p: string) =>
    setPerms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const submit = () => {
    const n = maxDisc === '' ? null : Math.min(100, Math.max(0, Math.round(Number(maxDisc))));
    save.mutate(
      { id: user.id, permissions: perms, maxDiscountPercent: n },
      {
        onSuccess: () => toast.success(t('controls.saved')),
        onError: (e) => toast.error(getApiErrorMessage(e, t('controls.saveFailed'))),
      },
    );
  };

  return (
    <tr className="border-b border-slate-100">
      <td className="py-2 pr-4">
        <div className="font-medium text-slate-900">
          {user.firstName} {user.lastName}
        </div>
        <div className="text-xs text-slate-500">{user.role}</div>
      </td>
      {ORDER_PERMISSIONS.map((p) => (
        <td key={p} className="px-2 py-2 text-center">
          <input
            type="checkbox"
            className="h-4 w-4"
            aria-label={`${user.firstName} ${p}`}
            checked={perms.includes(p)}
            onChange={() => toggle(p)}
          />
        </td>
      ))}
      <td className="px-2 py-2">
        <input
          type="number"
          min={0}
          max={100}
          className="w-20 rounded border border-slate-300 px-2 py-1"
          placeholder="%"
          disabled={!perms.includes('ORDER_DISCOUNT')}
          value={maxDisc}
          onChange={(e) => setMaxDisc(e.target.value)}
        />
      </td>
      <td className="py-2 pl-2">
        <Button size="sm" disabled={!dirty || save.isPending} onClick={submit}>
          {t('controls.save')}
        </Button>
      </td>
    </tr>
  );
}

function AuditLogCard() {
  const { t } = useTranslation('personnel');
  const formatCurrency = useFormatCurrency();
  const { data: me } = useMyOrderControls();
  const today = useMemo(() => new Date(), []);
  const [startDate, setStart] = useState(isoDay(new Date(today.getTime() - 6 * 86400000)));
  const [endDate, setEnd] = useState(isoDay(today));
  const [type, setType] = useState('');
  const canView = !!me?.canSetApprovalPin;
  const { data, isLoading } = useOrderAuditEvents(
    {
      startDate: new Date(`${startDate}T00:00:00`).toISOString(),
      endDate: new Date(`${endDate}T23:59:59.999`).toISOString(),
      type: type || undefined,
    },
    canView,
  );
  if (!canView) return null;

  const typeLabel = (k: string) => t(`controls.types.${k}`, k);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-2 flex items-center gap-2">
        <ScrollText className="h-5 w-5 text-primary-600" />
        <h2 className="font-semibold text-slate-900">{t('controls.logTitle')}</h2>
      </div>
      <p className="mb-4 text-sm text-slate-600">{t('controls.logHelp')}</p>
      <div className="mb-4 flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          {t('controls.from')}
          <input
            type="date"
            className="rounded border border-slate-300 px-2 py-1"
            value={startDate}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('controls.to')}
          <input
            type="date"
            className="rounded border border-slate-300 px-2 py-1"
            value={endDate}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('controls.type')}
          <select
            className="rounded border border-slate-300 px-2 py-1"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">{t('controls.allTypes')}</option>
            {ORDER_AUDIT_TYPES.map((k) => (
              <option key={k} value={k}>
                {typeLabel(k)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isLoading || !data ? (
        <p className="text-sm text-slate-500">…</p>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            {ORDER_AUDIT_TYPES.map((k) => {
              const s = data.summary.find((x) => x.type === k);
              return (
                <div key={k} className="rounded-lg bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">{typeLabel(k)}</div>
                  <div className="text-lg font-semibold text-slate-900">{s?.count ?? 0}</div>
                  <div className="text-xs text-slate-600">{formatCurrency(s?.amount ?? 0)}</div>
                </div>
              );
            })}
          </div>

          {data.byUser.length > 0 && (
            <div className="mb-4 overflow-x-auto">
              <h3 className="mb-2 text-sm font-semibold text-slate-800">{t('controls.byUser')}</h3>
              <table className="min-w-full text-sm">
                <tbody>
                  {data.byUser.map((r) => (
                    <tr key={`${r.actorName}-${r.type}`} className="border-b border-slate-100">
                      <td className="py-1 pr-4">{r.actorName}</td>
                      <td className="py-1 pr-4">{typeLabel(r.type)}</td>
                      <td className="py-1 pr-4 text-right">{r.count}</td>
                      <td className="py-1 text-right">{formatCurrency(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.events.length === 0 ? (
            <p className="text-sm text-slate-500">{t('controls.noEvents')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-3 font-medium">{t('controls.when')}</th>
                    <th className="py-2 pr-3 font-medium">{t('controls.type')}</th>
                    <th className="py-2 pr-3 font-medium">{t('controls.order')}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t('controls.amount')}</th>
                    <th className="py-2 pr-3 font-medium">{t('controls.who')}</th>
                    <th className="py-2 pr-3 font-medium">{t('controls.approvedBy')}</th>
                    <th className="py-2 font-medium">{t('controls.reason')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.events.map((e) => (
                    <tr key={e.id} className="border-b border-slate-100 align-top">
                      <td className="py-1 pr-3 whitespace-nowrap">
                        {new Date(e.createdAt).toLocaleString()}
                      </td>
                      <td className="py-1 pr-3">{typeLabel(e.type)}</td>
                      <td className="py-1 pr-3">{e.orderNumber ?? '—'}</td>
                      <td className="py-1 pr-3 text-right">{formatCurrency(Number(e.amount))}</td>
                      <td className="py-1 pr-3">{e.actorName}</td>
                      <td className="py-1 pr-3">{e.approvedByName ?? '—'}</td>
                      <td className="py-1">{e.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
