import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Spinner from '../../components/ui/Spinner';
import { canSignUpHere } from '../../features/nativeApp/appPages';
import { useEnterDemo } from '../../features/demo/useDemo';
import { isNativeApp } from '../../lib/native/platform';

/**
 * /demo — try the product without an account. Opens the shared demo
 * restaurant (reset regularly; payments and outbound messages are blocked there)
 * and drops the visitor on its dashboard, with a banner inviting them to
 * open their own restaurant.
 */
export default function DemoEntryPage() {
  const { t } = useTranslation('common');
  const { enterDemo } = useEnterDemo();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void enterDemo({ replace: true }).then((ok) => setFailed(!ok));
  }, [enterDemo]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
      {failed ? (
        <>
          <p className="text-lg font-semibold text-slate-900">{t('demo.publicFailed', 'The demo could not be opened right now.')}</p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                void enterDemo({ replace: true }).then((ok) => setFailed(!ok));
              }}
              className="btn-main px-4 py-2 min-h-11"
            >
              {t('demo.retry', 'Try again')}
            </button>
            <Link to={canSignUpHere() ? '/register' : '/login'} className="rounded-lg border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-white">
              {!isNativeApp()
                ? t('demo.signUp', 'Open my restaurant for free')
                : t(canSignUpHere() ? 'mobile:login.openAccount' : 'mobile:login.signIn')}
            </Link>
          </div>
        </>
      ) : (
        <>
          <Spinner />
          <p className="text-slate-600">{t('demo.opening', 'Opening the demo restaurant…')}</p>
        </>
      )}
    </div>
  );
}
