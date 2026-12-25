import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import { getApiErrorMessage } from '../../lib/api-error';
import { useUpdateBranch, type Branch } from './branchesApi';
import { addressOf } from './branchInfo';

function timezones(current: string): string[] {
  const known = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [
    'Europe/Istanbul',
    'Asia/Tashkent',
    'Europe/Moscow',
    'Asia/Dubai',
    'UTC',
  ];
  return known.includes(current) ? known : [current, ...known];
}

export default function BranchEditModal({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const { t } = useTranslation(['branch', 'common']);
  const update = useUpdateBranch();
  const [form, setForm] = useState(() => ({
    name: branch.name,
    code: branch.code ?? '',
    timezone: branch.timezone,
    ...addressOf(branch),
  }));
  const zones = useMemo(() => timezones(branch.timezone), [branch.timezone]);
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const save = async () => {
    const trim = (k: keyof typeof form) => form[k].trim();
    try {
      await update.mutateAsync({
        id: branch.id,
        input: {
          name: trim('name'),
          code: trim('code'),
          timezone: form.timezone,
          // The store fills the delivery address from this same record: keep
          // the parts this form doesn't show.
          address: {
            ...(branch.address ?? {}),
            line1: trim('line1'),
            district: trim('district'),
            city: trim('city'),
            postalCode: trim('postalCode'),
            phone: trim('phone'),
          },
        },
      });
      toast.success(t('branch:edit.saved'));
      onClose();
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('branch:edit.failed')));
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('branch:edit.title')} size="lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.name.trim()) void save();
        }}
      >
        <Input label={t('branch:edit.name')} maxLength={100} {...field('name')} />
        <Input label={t('branch:edit.address')} maxLength={200} placeholder={t('branch:edit.addressHint')} {...field('line1')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('branch:edit.district')} maxLength={80} {...field('district')} />
          <Input label={t('branch:edit.city')} maxLength={80} {...field('city')} />
          <Input label={t('branch:edit.postalCode')} inputMode="numeric" maxLength={10} {...field('postalCode')} />
          <Input label={t('branch:edit.phone')} type="tel" maxLength={30} {...field('phone')} />
          <Input label={t('branch:edit.code')} maxLength={32} placeholder="IST-01" {...field('code')} />
        </div>
        <label className="block text-sm font-medium text-slate-700">
          {t('branch:edit.timezone')}
          <select
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-100"
            {...field('timezone')}
          >
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common:app.cancel')}
          </Button>
          <Button type="submit" isLoading={update.isPending} disabled={!form.name.trim()}>
            {t('common:app.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
