import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Database, DoorClosed } from 'lucide-react';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { getApiErrorMessage } from '../../lib/api-error';
import { downloadBusinessData, useRequestClosure } from '../../features/privacy/privacyApi';

/** Ayarlar > Hesap ve veriler: KVKK export and account-closure request. */
const AccountDataSettingsPage = () => {
  const { t } = useTranslation('settings');
  const [downloading, setDownloading] = useState(false);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [requested, setRequested] = useState(false);
  const closure = useRequestClosure();

  const download = async () => {
    setDownloading(true);
    try {
      await downloadBusinessData();
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('accountData.failed')));
    } finally {
      setDownloading(false);
    }
  };

  const submitClosure = (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm(t('accountData.closeConfirm'))) return;
    closure.mutate(
      { password, reason: reason.trim() || undefined },
      {
        onSuccess: () => {
          setRequested(true);
          setPassword('');
        },
        onError: (err) => toast.error(getApiErrorMessage(err, t('accountData.failed'))),
      },
    );
  };

  return (
    <div className="h-full p-4 md:p-6 overflow-auto">
      <div className="mb-6">
        <h1 className="text-xl font-heading font-bold text-slate-900">{t('accountData.title')}</h1>
        <p className="text-sm text-slate-500 mt-1">{t('accountData.description')}</p>
      </div>
      <div className="max-w-3xl space-y-6">
        <SettingsSection
          title={t('accountData.exportTitle')}
          description={t('accountData.exportDesc')}
          icon={<Database className="w-4 h-4" />}
        >
          <div className="py-3">
            <Button onClick={download} isLoading={downloading}>
              {t('accountData.exportButton')}
            </Button>
          </div>
        </SettingsSection>

        <SettingsSection
          title={t('accountData.closeTitle')}
          description={t('accountData.closeDesc')}
          icon={<DoorClosed className="w-4 h-4" />}
        >
          {requested ? (
            <p className="py-3 text-sm text-emerald-700" role="status">
              {t('accountData.closeRequested')}
            </p>
          ) : (
            <form onSubmit={submitClosure} className="space-y-3 py-3">
              <Input
                label={t('accountData.password')}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Input
                label={t('accountData.reason')}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button type="submit" variant="danger" isLoading={closure.isPending} disabled={!password}>
                {t('accountData.closeButton')}
              </Button>
            </form>
          )}
        </SettingsSection>
      </div>
    </div>
  );
};

export default AccountDataSettingsPage;
