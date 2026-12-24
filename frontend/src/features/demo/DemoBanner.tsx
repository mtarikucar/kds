import { useTranslation } from 'react-i18next';
import { LogOut, PlayCircle, Rocket } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useOnboardingContext } from '../onboarding';
import { useExitDemo } from './useDemo';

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
      className="mx-3 mt-2 flex shrink-0 items-center gap-3 rounded-2xl bg-amber-200 py-1.5 pe-1.5 ps-4 text-sm text-slate-900 sm:mx-4 md:mx-6"
    >
      <span className="shrink-0 flex-1 font-semibold lg:hidden">{t('demo.short', 'Demo')}</span>
      <span className="hidden min-w-0 truncate flex-1 font-medium lg:block">
        {t('demo.banner', {
          defaultValue:
            'Demo modundasınız — örnek bir restoranı keşfediyorsunuz. Değişiklikler düzenli olarak sıfırlanır.',
        })}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => startTour()}
          className="hidden min-h-9 items-center gap-1.5 rounded-full px-3 font-semibold hover:bg-slate-900/10 lg:inline-flex"
        >
          <PlayCircle className="h-4 w-4" aria-hidden="true" />
          {t('demo.startTour', { defaultValue: 'Tanıtım turunu başlat' })}
        </button>
        {anonymous ? (
          <button
            type="button"
            onClick={() => exitDemo('/register')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap min-h-9 rounded-full bg-slate-900 px-3 font-semibold sm:px-4 text-white hover:bg-slate-800"
          >
            <Rocket className="hidden h-4 w-4 sm:block" aria-hidden="true" />
            {t('demo.signUp', { defaultValue: 'Kendi restoranımı ücretsiz aç' })}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => exitDemo()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap min-h-9 rounded-full bg-slate-900 px-3 font-semibold sm:px-4 text-white hover:bg-slate-800"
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
