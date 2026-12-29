import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import Button from '../../components/ui/Button';
import Spinner from '../../components/ui/Spinner';
import { useLogout, useProfile } from '../../features/auth/authApi';
import {
  useAnswerAssistant,
  useAssistantRequest,
  type AssistantAccess,
} from '../../features/assistants/assistantsApi';
import { getApiErrorMessage } from '../../lib/api-error';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';

/** Kept apart so tests can watch it; the server has checked the address. */
export const leave = { to: (url: string) => window.location.assign(url) };

const Sheet = ({ children }: { children: ReactNode }) => (
  <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
    <div className="sheet w-full max-w-lg space-y-5 p-6 sm:p-8">{children}</div>
  </main>
);

const Notice = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <Sheet>
    <div role="status" className="space-y-2">
      <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
      <p className="text-slate-700">{text}</p>
    </div>
    {children}
  </Sheet>
);

/**
 * An AI assistant asked to be let into the restaurant and sent its user here.
 * The person sees who asks, where the access goes and what it allows; the
 * less powerful choice is the one already made.
 */
const ConnectAssistantPage = () => {
  const { t } = useTranslation('assistants');
  const [params] = useSearchParams();
  const id = params.get('request');
  const user = useAuthStore((s) => s.user);
  const demo = useAuthStore((s) => s.demoMode);
  const { data: profile } = useProfile();
  const { mutate: logout, isPending: leaving } = useLogout();
  const mayConnect = !demo && (user?.role === UserRole.ADMIN || user?.role === UserRole.MANAGER);
  const request = useAssistantRequest(id, mayConnect);
  const answer = useAnswerAssistant(id);
  const [access, setAccess] = useState<AssistantAccess>('read');

  const toPanel = (
    <Link to="/dashboard" className="inline-block font-semibold text-primary-700 underline">
      {t('consent.toPanel')}
    </Link>
  );
  // ProtectedRoute brings them back here after they sign in again.
  const switchAccount = (
    <button
      type="button"
      onClick={() => logout()}
      disabled={leaving}
      className="font-semibold text-primary-700 underline"
    >
      {t('consent.switchAccount')}
    </button>
  );

  if (!id) {
    return (
      <Notice title={t('consent.unknown')} text={t('consent.unknownDesc')}>
        {toPanel}
      </Notice>
    );
  }
  if (demo) {
    return <Notice title={t('consent.demo')} text={t('consent.demoDesc')}>{toPanel}</Notice>;
  }
  if (!mayConnect) {
    return (
      <Notice title={t('consent.wrongRole')} text={t('consent.wrongRoleDesc', { email: user?.email })}>
        {switchAccount}
      </Notice>
    );
  }
  if (answer.isSuccess) {
    return (
      <Notice
        title={t(answer.variables ? 'consent.allowed' : 'consent.denied')}
        text={t('consent.closeHint')}
      />
    );
  }
  if (request.isLoading) {
    return (
      <Sheet>
        <Spinner />
      </Sheet>
    );
  }
  if (!request.data) {
    const gone = (request.error as { response?: { status?: number } } | null)?.response?.status === 404;
    return gone ? (
      <Notice title={t('consent.expired')} text={t('consent.expiredDesc')}>{toPanel}</Notice>
    ) : (
      <Notice title={t('loadFailed')} text={t('failed')}>
        <Button onClick={() => request.refetch()}>{t('retry')}</Button>
      </Notice>
    );
  }

  const ask = request.data;
  const reply = (choice: AssistantAccess | null) =>
    answer.mutate(choice, {
      onSuccess: (url) => leave.to(url),
      onError: (e) => toast.error(getApiErrorMessage(e, t('failed'))),
    });
  const facts: [string, string][] = [
    ...(profile?.tenantName ? [[t('consent.restaurant'), profile.tenantName] as [string, string]] : []),
    [t('consent.account'), user!.email],
    [
      t('consent.sendsTo'),
      ask.onThisDevice ? t('consent.thisDevice', { host: ask.host }) : ask.host,
    ],
  ];
  const choices: AssistantAccess[] = ask.access === 'write' ? ['read', 'write'] : ['read'];

  return (
    <Sheet>
      <h1 className="break-words text-2xl font-semibold text-slate-900">
        {t('consent.title', { app: ask.clientName })}
      </h1>
      <dl className="space-y-2 border-y border-slate-200 py-4">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-slate-600">{label}</dt>
            <dd className="break-all font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      {!ask.clientHost && <p className="text-sm text-slate-700">{t('consent.nameWarning')}</p>}

      <fieldset className="space-y-2">
        <legend className="mb-2 font-semibold text-slate-900">{t('consent.choose')}</legend>
        {choices.map((c) => (
          <label
            key={c}
            className={`flex cursor-pointer items-start gap-3 rounded-btn border p-4 ${
              access === c ? 'border-primary-600 bg-primary-50' : 'border-slate-200'
            }`}
          >
            <input
              type="radio"
              name="access"
              value={c}
              checked={access === c}
              onChange={() => setAccess(c)}
              className="mt-1 h-4 w-4 shrink-0 accent-primary-700"
            />
            <span>
              <span className="block font-semibold text-slate-900">{t(`consent.${c}`)}</span>
              <span className="block text-sm text-slate-600">{t(`consent.${c}Desc`)}</span>
            </span>
          </label>
        ))}
        <p className="pt-1 text-sm text-slate-600">{t('consent.never')}</p>
      </fieldset>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={() => reply(null)} disabled={answer.isPending}>
          {t('consent.deny')}
        </Button>
        <Button onClick={() => reply(access)} isLoading={answer.isPending}>
          {t('consent.allow')}
        </Button>
      </div>
      <p className="text-sm">{switchAccount}</p>
    </Sheet>
  );
};

export default ConnectAssistantPage;
