import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, Clock, Send, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import { useCustomerAppSettings } from '../../features/customerApp/customerAppApi';
import {
  useCancelPushCampaign,
  useCreatePushCampaign,
  usePushOverview,
  type QuietSlot,
} from '../../features/push/pushCampaignApi';

type When = 'now' | 'quiet' | 'custom';

const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Customers > "Bildirim gönder": push campaigns to guests who opted in. */
export default function PushCampaignsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation('customers');
  const { data } = usePushOverview(isOpen);
  const app = useCustomerAppSettings();
  const create = useCreatePushCampaign();
  const cancel = useCancelPushCampaign();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [when, setWhen] = useState<When>('now');
  const [slot, setSlot] = useState<QuietSlot | null>(null);
  const [custom, setCustom] = useState(() => toLocalInput(new Date(Date.now() + 3600_000)));

  const dayName = useMemo(() => {
    const f = new Intl.DateTimeFormat(i18n.language, { weekday: 'long' });
    // 2026-12-20 is a Sunday.
    return (dow: number) => f.format(new Date(Date.UTC(2026, 11, 20 + dow, 12)));
  }, [i18n.language]);
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  const submit = async () => {
    if (!title.trim() || !body.trim()) {
      toast.error(t('push.required'));
      return;
    }
    let scheduledAt: string | undefined;
    if (when === 'quiet') {
      if (!slot) {
        toast.error(t('push.pickSlot'));
        return;
      }
      scheduledAt = slot.nextAt;
    } else if (when === 'custom') {
      const d = new Date(custom);
      if (Number.isNaN(d.getTime())) return;
      scheduledAt = d.toISOString();
    }
    try {
      await create.mutateAsync({ title: title.trim(), body: body.trim(), scheduledAt });
      toast.success(scheduledAt ? t('push.scheduled') : t('push.sending'));
      setTitle('');
      setBody('');
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('push.failed')));
    }
  };

  const appLive = app.data?.enabled;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('push.title')} size="lg">
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <Users className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong className="text-slate-900">{t('push.audience', { count: data?.audience ?? 0 })}</strong>{' '}
            {appLive ? t('push.audienceHint') : t('push.needsApp')}
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-[1fr_240px]">
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">{t('push.fieldTitle')}</span>
              <input
                value={title}
                maxLength={60}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('push.titlePlaceholder')}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">{t('push.fieldBody')}</span>
              <textarea
                value={body}
                maxLength={200}
                rows={3}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t('push.bodyPlaceholder')}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
              />
              <span className="text-xs text-slate-400">{body.length}/200</span>
            </label>

            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium text-slate-700">{t('push.when')}</legend>
              <div className="flex flex-wrap gap-2">
                {(['now', 'quiet', 'custom'] as When[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWhen(w)}
                    className={`rounded-chip border px-3 py-1 ${
                      when === w ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-slate-300 text-slate-600'
                    }`}
                  >
                    {t(`push.when_${w}`)}
                  </button>
                ))}
              </div>
              {when === 'quiet' &&
                (data?.quietSlots.length ? (
                  <div className="space-y-1.5">
                    <p className="text-xs text-slate-500">{t('push.quietHint')}</p>
                    <div className="flex flex-wrap gap-2">
                      {data.quietSlots.map((s) => (
                        <button
                          key={`${s.dayOfWeek}-${s.hour}`}
                          type="button"
                          onClick={() => setSlot(s)}
                          className={`rounded-lg border px-3 py-1.5 text-left ${
                            slot === s ? 'border-primary-600 bg-primary-50' : 'border-slate-300'
                          }`}
                        >
                          <span className="block font-medium capitalize text-slate-800">
                            {dayName(s.dayOfWeek)} {String(s.hour).padStart(2, '0')}:00
                          </span>
                          <span className="block text-xs text-slate-500">
                            {t('push.quietOrders', { count: s.orders })}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">{t('push.quietNone')}</p>
                ))}
              {when === 'custom' && (
                <input
                  type="datetime-local"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-1.5"
                  aria-label={t('push.when_custom')}
                />
              )}
            </fieldset>
          </div>

          <div>
            <span className="text-xs font-medium text-slate-500">{t('push.preview')}</span>
            <div className="mt-1 rounded-xl bg-slate-800 p-3 text-white shadow">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Bell className="h-3 w-3" /> {app.data?.shortName || app.data?.restaurantName || ''} · {t('push.now')}
              </div>
              <p className="mt-1 text-sm font-semibold">{title || t('push.titlePlaceholder')}</p>
              <p className="text-xs text-slate-200">{body || t('push.bodyPlaceholder')}</p>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('common:app.close')}
          </Button>
          <Button onClick={() => void submit()} disabled={create.isPending || !data?.audience}>
            {when === 'now' ? <Send className="mr-1.5 h-4 w-4" /> : <Clock className="mr-1.5 h-4 w-4" />}
            {when === 'now' ? t('push.sendNow') : t('push.schedule')}
          </Button>
        </div>

        {!!data?.campaigns.length && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-slate-800">{t('push.history')}</h4>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {data.campaigns.map((c) => (
                <li key={c.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{c.title}</p>
                    <p className="text-xs text-slate-500">
                      {t(`push.status_${c.status}`)} · {fmt(c.sentAt ?? c.scheduledAt)}
                      {c.status === 'SENT' && ` · ${t('push.delivered', { count: c.sentCount })}`}
                    </p>
                  </div>
                  {c.status === 'SCHEDULED' && (
                    <button
                      type="button"
                      onClick={() => cancel.mutate(c.id)}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" /> {t('push.cancel')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
