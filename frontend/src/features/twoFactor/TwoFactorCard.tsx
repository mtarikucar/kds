import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ShieldCheck } from 'lucide-react';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  useTwoFactorDisable,
  useTwoFactorEnable,
  useTwoFactorSetup,
  useTwoFactorStatus,
  type TwoFactorSetup,
} from './twoFactorApi';

/** Profile card: turn İki adımlı doğrulama on/off with an authenticator app. */
const TwoFactorCard = () => {
  const { t } = useTranslation('auth');
  const { data: status } = useTwoFactorStatus();
  const setup = useTwoFactorSetup();
  const enable = useTwoFactorEnable();
  const disable = useTwoFactorDisable();
  const [pending, setPending] = useState<TwoFactorSetup | null>(null);
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const fail = (e: unknown) => toast.error(getApiErrorMessage(e, t('twoFactor.failed')));

  const start = () =>
    setup.mutate(undefined, {
      onSuccess: (d) => {
        setPending(d);
        setCode('');
      },
      onError: fail,
    });

  const confirm = (e: React.FormEvent) => {
    e.preventDefault();
    enable.mutate(code.trim(), {
      onSuccess: (d) => {
        setPending(null);
        setCode('');
        setBackupCodes(d.backupCodes);
        toast.success(t('twoFactor.enabled'));
      },
      onError: fail,
    });
  };

  const turnOff = (e: React.FormEvent) => {
    e.preventDefault();
    disable.mutate(code.trim(), {
      onSuccess: () => {
        setCode('');
        setBackupCodes(null);
        toast.success(t('twoFactor.disabled'));
      },
      onError: fail,
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/60 p-6">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
        </div>
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{t('twoFactor.title')}</h3>
          <p className="text-sm text-slate-500">
            {status?.enabled ? t('twoFactor.statusOn') : t('twoFactor.statusOff')}
          </p>
        </div>
      </div>

      {backupCodes && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-900">{t('twoFactor.backupTitle')}</p>
          <p className="mt-1 text-xs text-amber-800">{t('twoFactor.backupHint')}</p>
          <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-sm" aria-label={t('twoFactor.backupTitle')}>
            {backupCodes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      {!status?.enabled && !pending && (
        <>
          <p className="mb-4 text-sm text-slate-600">{t('twoFactor.description')}</p>
          <Button onClick={start} isLoading={setup.isPending}>
            {t('twoFactor.start')}
          </Button>
        </>
      )}

      {!status?.enabled && pending && (
        <form onSubmit={confirm} className="space-y-3">
          <p className="text-sm text-slate-600">{t('twoFactor.scan')}</p>
          <img src={pending.qrDataUrl} alt={t('twoFactor.qrAlt')} className="h-44 w-44" />
          <p className="text-xs text-slate-500">
            {t('twoFactor.manual')} <code className="break-all">{pending.secret}</code>
          </p>
          <Input
            label={t('twoFactor.code')}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" isLoading={enable.isPending} disabled={code.trim().length < 6}>
            {t('twoFactor.confirm')}
          </Button>
        </form>
      )}

      {status?.enabled && (
        <form onSubmit={turnOff} className="space-y-3">
          <p className="text-sm text-slate-600">
            {t('twoFactor.backupLeft', { count: status.backupCodesLeft })}
          </p>
          <Input
            label={t('twoFactor.codeToDisable')}
            autoComplete="one-time-code"
            maxLength={14}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" variant="outline" isLoading={disable.isPending} disabled={code.trim().length < 6}>
            {t('twoFactor.disable')}
          </Button>
        </form>
      )}
    </div>
  );
};

export default TwoFactorCard;
