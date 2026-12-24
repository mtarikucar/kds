import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, MonitorSmartphone } from 'lucide-react';
import Button from '../../components/ui/Button';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { getApiErrorMessage, getApiErrorStatus } from '../../lib/api-error';
import { useAuthStore } from '../../store/authStore';
import { screenHome, useBecomeScreen } from './screensApi';

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

/**
 * /ekran: turns the device it is opened on into a kitchen screen or a waiter
 * tablet, with the code from the branch page. The QR code there brings the
 * code along; becoming the screen still takes a press.
 */
export default function BecomeScreenPage() {
  const { t } = useTranslation(['branch', 'common']);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState(() => clean(params.get('kod') ?? ''));
  const user = useAuthStore((s) => (s.isAuthenticated ? s.user : null));
  const become = useBecomeScreen();

  const failure = !become.error
    ? null
    : getApiErrorStatus(become.error) === 404
      ? t('branch:become.badCode')
      : getApiErrorStatus(become.error) === 429
        ? t('branch:become.tooMany')
        : getApiErrorMessage(become.error, t('branch:become.failed'));

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 p-4">
      <div className="absolute end-4 top-4">
        <LanguageSwitcher />
      </div>
      <form
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length !== 6 || become.isPending) return;
          become.mutate(code, {
            onSuccess: (s) => navigate(screenHome(s.screen.kind), { replace: true }),
          });
        }}
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-50 text-primary-600">
          <MonitorSmartphone className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="mt-4 font-heading text-2xl font-bold text-slate-900">{t('branch:become.title')}</h1>
        <p className="mt-1.5 text-slate-600">{t('branch:become.intro')}</p>

        <label htmlFor="screen-code" className="mt-6 block text-sm font-medium text-slate-700">
          {t('branch:become.code')}
        </label>
        <input
          id="screen-code"
          value={code}
          onChange={(e) => setCode(clean(e.target.value))}
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          dir="ltr"
          placeholder="A4F9K2"
          className="mt-1.5 h-16 w-full rounded-xl border border-slate-300 text-center font-mono text-3xl font-semibold tracking-[.3em] text-slate-900 placeholder:text-slate-300 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-100"
        />

        {user && (
          <p className="mt-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t('branch:become.replaces', { name: `${user.firstName} ${user.lastName}`.trim() })}
          </p>
        )}
        {failure && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">
            {failure}
          </p>
        )}

        <Button type="submit" size="lg" className="mt-5 w-full" disabled={code.length !== 6} isLoading={become.isPending}>
          {t('branch:become.connect')}
        </Button>
        <p className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-500">
          {t('branch:become.where')}{' '}
          <Link to="/login" className="font-medium text-primary-700 hover:underline">
            {t('branch:become.login')}
          </Link>
        </p>
      </form>
    </main>
  );
}
