import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Copy, Plug, Sparkles } from 'lucide-react';
import Button from '../../components/ui/Button';
import Spinner from '../../components/ui/Spinner';
import { PageTitle } from '../../components/layout/PageTitle';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { useFormatDate } from '../../hooks/useFormatDate';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  useAssistants,
  useDisconnectAssistant,
  type AssistantConnection,
} from '../../features/assistants/assistantsApi';

/** Ayarlar > Yapay zekâ asistanı: the address to connect to, and who is connected. */
const AssistantsSettingsPage = () => {
  const { t } = useTranslation('assistants');
  const { formatDateTime } = useFormatDate();
  const { data, isLoading, isError, refetch } = useAssistants();
  const disconnect = useDisconnectAssistant();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data!.url);
      toast.success(t('copied'));
    } catch {
      toast.error(t('failed'));
    }
  };

  const cut = (c: AssistantConnection) => {
    if (!window.confirm(t('disconnectConfirm', { name: c.clientName }))) return;
    disconnect.mutate(c.id, {
      onSuccess: () => toast.success(t('disconnected')),
      onError: (e) => toast.error(getApiErrorMessage(e, t('failed'))),
    });
  };

  return (
    <div className="pb-4">
      <PageTitle>{t('title')}</PageTitle>
      {isLoading ? (
        <Spinner />
      ) : isError || !data ? (
        <div role="alert" className="sheet max-w-3xl space-y-3 p-5">
          <p className="text-slate-900">{t('loadFailed')}</p>
          <Button variant="outline" onClick={() => refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <div className="max-w-3xl space-y-6">
          <SettingsSection
            title={t('addressTitle')}
            description={t('addressDesc')}
            icon={<Sparkles className="h-4 w-4" />}
          >
            <div className="space-y-4 py-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code
                  aria-label={t('address')}
                  dir="ltr"
                  className="min-w-0 flex-1 select-all break-all rounded-btn bg-slate-100 px-4 py-3 text-base text-slate-900"
                >
                  {data.url}
                </code>
                <Button onClick={copy}>
                  <Copy className="me-2 h-4 w-4" aria-hidden />
                  {t('copy')}
                </Button>
              </div>
              <ul className="list-disc space-y-1.5 ps-5 text-slate-700">
                <li>{t('claude')}</li>
                <li>{t('chatgpt')}</li>
                <li>{t('other')}</li>
              </ul>
              <p className="text-sm text-slate-600">{t('privacy')}</p>
            </div>
          </SettingsSection>

          <SettingsSection
            title={t('listTitle')}
            description={t('passwordNote')}
            icon={<Plug className="h-4 w-4" />}
          >
            {data.connections.length === 0 ? (
              <p className="py-3 text-slate-600">{t('empty')}</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {data.connections.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-slate-900">
                        {c.clientName}
                        <span className="ms-2 font-normal text-slate-600">
                          {t(c.access === 'write' ? 'canWrite' : 'canRead')}
                        </span>
                      </p>
                      <p className="text-sm text-slate-600">
                        {t('by', { name: c.userName })} · {t('since', { date: formatDateTime(c.createdAt) })}
                      </p>
                      <p className="text-sm text-slate-600">
                        {c.lastUsedAt
                          ? t('lastUsed', { date: formatDateTime(c.lastUsedAt) })
                          : t('neverUsed')}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => cut(c)}
                      disabled={disconnect.isPending}
                      aria-label={`${t('disconnect')}: ${c.clientName}`}
                    >
                      {t('disconnect')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </SettingsSection>
        </div>
      )}
    </div>
  );
};

export default AssistantsSettingsPage;
