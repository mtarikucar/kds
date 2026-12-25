import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Smartphone } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useLogout } from '../auth/authApi';

/** Shown for a page the phone app does not have (see appPages.ts). */
export default function NotInApp() {
  const { t } = useTranslation('mobile');
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const { mutate: logout } = useLogout();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-white p-6 text-center">
      <Smartphone className="h-8 w-8 text-slate-500" aria-hidden />
      <h1 className="text-xl font-semibold text-slate-900">{t('notInApp.title')}</h1>
      <p className="max-w-sm text-slate-600">{t('notInApp.body')}</p>
      <Link to={signedIn ? '/dashboard' : '/login'} replace className="btn-main mt-3 inline-flex min-h-11 items-center px-5">
        {t('notInApp.back')}
      </Link>
      {signedIn && (
        <button type="button" onClick={() => logout()} className="min-h-11 px-4 text-slate-600 underline">
          {t('common:app.logout')}
        </button>
      )}
    </main>
  );
}
