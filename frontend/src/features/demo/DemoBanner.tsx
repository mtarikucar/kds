import { useTranslation } from 'react-i18next';
import { LogOut, PlayCircle, Rocket } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { canSignUpHere } from '../nativeApp/appPages';
import { useOnboardingContext } from '../onboarding';
import { useExitDemo } from './useDemo';
import { isNativeApp } from '../../lib/native/platform';

/**
 * Persistent banner shown while the user is exploring the shared demo
 * restaurant. Source of truth is authStore.demoMode (not user.isDemo, which a
 * profile refetch can drop). Offers to (re)start the guided tour and to return
 * to the real account. Rendered inside OnboardingProvider so startTour is in
 * scope.
 */
export function DemoBanner() {
  const { t } = useTranslation('common');
  const demoMode = useAuthStore((s) => s.demoMode);
  const { startTour } = useOnboardingContext();
  const { exitDemo } = useExitDemo();
  // Opened from the public site without an account: invite them to sign up.
  const anonymous = useAuthStore((s) => s.demoMode && !s.realSession?.user);

  if (!demoMode) return null;

  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-amber-50 py-1 pe-1.5 ps-4 text-sm text-slate-800 md:px-6"
    >
      <span className="flex-1 shrink-0 font-medium lg:hidden">{t('demo.short', 'Demo')}</span>
      <span className="hidden min-w-0 truncate flex-1 lg:block">
        {t('demo.banner', {
          defaultValue:
            'Demo modundasınız — örnek bir restoranı keşfediyorsunuz. Değişiklikler düzenli olarak sıfırlanır.',
        })}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => startTour()}
          className="hidden min-h-9 items-center gap-1.5 rounded-btn px-3 font-semibold hover:bg-slate-900/10 lg:inline-flex"
        >
          <PlayCircle className="h-4 w-4" aria-hidden="true" />
          {t('demo.startTour', { defaultValue: 'Tanıtım turunu başlat' })}
        </button>
        {anonymous ? (
          <button
            type="button"
            onClick={() => exitDemo(canSignUpHere() ? '/register' : '/login')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap min-h-9 rounded-btn px-3 font-semibold text-primary-700 hover:bg-slate-900/5 sm:px-4"
          >
            <Rocket className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            {!isNativeApp()
              ? t('demo.signUp', { defaultValue: 'Kendi restoranımı ücretsiz aç' })
              : t(canSignUpHere() ? 'mobile:login.openAccount' : 'mobile:login.signIn')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => exitDemo()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap min-h-9 rounded-btn px-3 font-semibold text-primary-700 hover:bg-slate-900/5 sm:px-4"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {t('demo.exit', { defaultValue: 'Hesabıma dön' })}
          </button>
        )}
      </div>
    </div>
  );
}

export default DemoBanner;
