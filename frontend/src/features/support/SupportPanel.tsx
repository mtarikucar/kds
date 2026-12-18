import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Phone, PhoneCall, MessageCircle, BookOpen, Mail, Check } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../../store/authStore';
import { useCreateContactMessage } from '../contact';
import {
  HELP_CENTER_URL,
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_E164,
  supportWhatsAppUrl,
} from './supportConfig';

interface Props {
  /** Where the panel is shown; goes into the call-back request. */
  context: string;
  /** Compact = list rows only (header popover); default = titled card. */
  compact?: boolean;
}

/**
 * "Talk to a person" — phone, a call-back request, WhatsApp (when
 * configured), help center and e-mail. The call-back request reuses the
 * public contact form endpoint, filled from the signed-in account, so the
 * team gets the owner's name, phone and restaurant without a form.
 */
export default function SupportPanel({ context, compact = false }: Props) {
  const { t } = useTranslation('common');
  const user = useAuthStore((s) => s.user);
  const { mutate, isPending } = useCreateContactMessage();
  const [requested, setRequested] = useState(false);

  const demoMode = useAuthStore((s) => s.demoMode);
  const canRequestCall = !!user && !user.isDemo && !demoMode && !!user.email;
  const whatsapp = supportWhatsAppUrl(t('support.whatsappText', 'Merhaba, HummyTummy kurulumu için yardım istiyorum.'));

  const requestCall = () => {
    if (!user) return;
    mutate(
      {
        name: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email,
        email: user.email,
        phone: user.phone ?? undefined,
        message: `[Beni arayın] ${user.tenantName ?? ''} — ${context}. Kurulum için telefonla yardım istiyor.`,
      },
      {
        onSuccess: () => {
          setRequested(true);
          toast.success(t('support.callRequested', 'Thanks! We will call you on your registered phone soon.'));
        },
        onError: () => toast.error(t('support.callRequestFailed', 'Could not send. Please call us instead.')),
      },
    );
  };

  const row =
    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors w-full text-left';

  const rows = (
    <div className="space-y-1">
      <a href={`tel:${SUPPORT_PHONE_E164}`} className={row}>
        <Phone className="h-4 w-4 text-primary-600" aria-hidden />
        <span className="flex-1">
          {t('support.call', 'Call us')}
          <span className="block text-xs text-slate-500">{SUPPORT_PHONE_DISPLAY}</span>
        </span>
      </a>
      {canRequestCall && (
        <button type="button" onClick={requestCall} disabled={isPending || requested} className={row}>
          {requested ? (
            <Check className="h-4 w-4 text-green-600" aria-hidden />
          ) : (
            <PhoneCall className="h-4 w-4 text-primary-600" aria-hidden />
          )}
          <span className="flex-1">
            {requested ? t('support.callRequestedShort', 'Call-back requested') : t('support.callMe', 'Call me back')}
            {!requested && (
              <span className="block text-xs text-slate-500">
                {t('support.callMeHint', 'We call the number on your account')}
              </span>
            )}
          </span>
        </button>
      )}
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={row}>
          <MessageCircle className="h-4 w-4 text-green-600" aria-hidden />
          <span className="flex-1">WhatsApp</span>
        </a>
      )}
      <a href={HELP_CENTER_URL} target="_blank" rel="noopener noreferrer" className={row}>
        <BookOpen className="h-4 w-4 text-slate-500" aria-hidden />
        <span className="flex-1">{t('support.helpCenter', 'Help center')}</span>
      </a>
      <a href={`mailto:${SUPPORT_EMAIL}`} className={row}>
        <Mail className="h-4 w-4 text-slate-500" aria-hidden />
        <span className="flex-1">{SUPPORT_EMAIL}</span>
      </a>
    </div>
  );

  if (compact) return rows;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="font-semibold text-slate-900">{t('support.title', 'Set it up together with us')}</p>
      <p className="mt-1 mb-3 text-sm text-slate-600">
        {t('support.subtitle', 'A real person helps you on the phone, free of charge.')}
      </p>
      {rows}
    </div>
  );
}
