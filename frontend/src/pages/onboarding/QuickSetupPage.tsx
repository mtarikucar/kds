import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  Coffee,
  UtensilsCrossed,
  Sandwich,
  Flame,
  Croissant,
  Wine,
  Camera,
  ListChecks,
  PencilLine,
  Minus,
  Plus,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import Button from '../../components/ui/Button';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { useCommitMenuImport, useMenuImportStatus } from '../../features/menu/menuApi';
import { useUpdateOnboarding } from '../../features/onboarding/onboardingApi';
import { setupProgressKey, useSetupProgress } from '../../features/onboarding/setupApi';
import {
  BUSINESS_TYPES,
  DEFAULT_TABLES,
  sampleMenuFor,
  sampleProductCount,
  type BusinessType,
} from '../../features/onboarding/sampleMenus';
import SupportPanel from '../../features/support/SupportPanel';

type MenuChoice = 'photo' | 'sample' | 'manual';
type Step = 'type' | 'menu' | 'tables' | 'done';

const TYPE_ICONS: Record<BusinessType, typeof Coffee> = {
  cafe: Coffee,
  restaurant: UtensilsCrossed,
  fastfood: Sandwich,
  kebab: Flame,
  bakery: Croissant,
  bar: Wine,
};

const MAX_TABLES = 60;

/**
 * Quick setup — the first screen a new owner sees after sign-up.
 *
 * Three short questions (what kind of place, how to add the menu, how many
 * tables), then we do the work: a starter menu if they want one, numbered
 * tables (each gets its QR code automatically), and a single next step —
 * place a test order. Modeled on the "ask 2–3 questions, then personalize"
 * pattern that converts far better than a product tour.
 *
 * Re-entrant: if the menu or tables already exist, those steps only report
 * what is there and create nothing new.
 */
export default function QuickSetupPage() {
  const { t, i18n } = useTranslation('onboarding');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { data: progress, isLoading } = useSetupProgress();
  const { data: importStatus } = useMenuImportStatus();
  const commitMenu = useCommitMenuImport();
  const { mutate: persistOnboarding } = useUpdateOnboarding();

  const [step, setStep] = useState<Step>('type');
  const [type, setType] = useState<BusinessType | null>(null);
  const [menu, setMenu] = useState<MenuChoice>('sample');
  const [tables, setTables] = useState(8);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState({ products: 0, tables: 0 });

  const hasMenu = (progress?.products ?? 0) > 0;
  const hasTables = (progress?.tables ?? 0) > 0;
  const photoAvailable = importStatus?.configured !== false;
  const photoFree = !!importStatus?.welcomeAvailable;

  // Default menu path: photo when its free first import is on offer.
  useEffect(() => {
    if (hasMenu) setMenu('manual');
    else if (photoAvailable && photoFree) setMenu('photo');
  }, [hasMenu, photoAvailable, photoFree]);

  const isOwner = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const steps: Step[] = ['type', 'menu', 'tables'];
  const stepIndex = steps.indexOf(step);

  const typeLabel = useMemo(
    () =>
      ({
        cafe: t('quickSetup.types.cafe', 'Cafe'),
        restaurant: t('quickSetup.types.restaurant', 'Restaurant'),
        fastfood: t('quickSetup.types.fastfood', 'Fast food / Burger'),
        kebab: t('quickSetup.types.kebab', 'Kebab / Pide'),
        bakery: t('quickSetup.types.bakery', 'Bakery / Patisserie'),
        bar: t('quickSetup.types.bar', 'Bar / Pub'),
      }) as Record<BusinessType, string>,
    [t],
  );

  if (!user) return <Navigate to="/login" replace />;
  if (!isOwner || user.isDemo || useAuthStore.getState().demoMode) return <Navigate to="/dashboard" replace />;

  const markWelcomeSeen = () => {
    useUiStore.getState().setHasSeenWelcome(true);
    persistOnboarding({ hasSeenWelcome: true });
  };

  const finish = async () => {
    setBusy(true);
    let products = 0;
    let made = 0;
    try {
      if (menu === 'sample' && type && !hasMenu) {
        const summary = await commitMenu.mutateAsync(sampleMenuFor(type, i18n.language));
        products = summary.productsCreated;
      }
      if (!hasTables && tables > 0) {
        for (let n = 1; n <= tables; n++) {
          await api.post('/tables', { number: String(n), capacity: 4 });
          made++;
        }
        queryClient.invalidateQueries({ queryKey: ['tables'] });
        queryClient.invalidateQueries({ queryKey: ['floorPlan'] });
      }
      markWelcomeSeen();
      setCreated({ products, tables: made });
      queryClient.invalidateQueries({ queryKey: setupProgressKey });
      setStep('done');
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('quickSetup.failed', 'Something went wrong. Please try again.')));
      if (made > 0) setCreated({ products, tables: made });
    } finally {
      setBusy(false);
    }
  };

  const skipAll = () => {
    markWelcomeSeen();
    navigate('/dashboard', { replace: true });
  };

  const choice = (
    active: boolean,
    onClick: () => void,
    Icon: typeof Coffee,
    title: string,
    hint?: string,
    badge?: string,
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-colors ${
        active ? 'border-primary-500 bg-primary-50' : 'border-slate-200 bg-white hover:border-slate-300'
      }`}
    >
      <Icon className={`mt-0.5 h-6 w-6 shrink-0 ${active ? 'text-primary-600' : 'text-slate-500'}`} aria-hidden />
      <span className="flex-1">
        <span className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
          {title}
          {badge && (
            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">{badge}</span>
          )}
        </span>
        {hint && <span className="mt-0.5 block text-sm text-slate-600">{hint}</span>}
      </span>
    </button>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto flex min-h-screen max-w-xl flex-col px-4 py-8">
        <div className="mb-6 flex items-center justify-between">
          <img src="/logo.png" alt="HummyTummy" className="h-8 w-auto" onError={(e) => (e.currentTarget.style.display = 'none')} />
          {step !== 'done' && (
            <button type="button" onClick={skipAll} className="text-sm text-slate-500 hover:text-slate-700">
              {t('quickSetup.skip', 'Skip for now')}
            </button>
          )}
        </div>

        {step !== 'done' && (
          <div className="mb-6">
            <p className="text-sm font-medium text-primary-700">
              {t('quickSetup.stepOf', { current: stepIndex + 1, total: steps.length, defaultValue: 'Step {{current}} of {{total}}' })}
            </p>
            <div className="mt-2 flex gap-1.5" aria-hidden>
              {steps.map((s, i) => (
                <div key={s} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-primary-500' : 'bg-slate-200'}`} />
              ))}
            </div>
          </div>
        )}

        {step === 'type' && (
          <section>
            <h1 className="text-2xl font-semibold text-slate-900">
              {t('quickSetup.typeTitle', { name: user.tenantName || '', defaultValue: 'Welcome! What kind of place do you run?' })}
            </h1>
            <p className="mt-1 text-slate-600">
              {t('quickSetup.typeHint', 'We prepare a ready-to-try setup for you. You can change everything later.')}
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              {BUSINESS_TYPES.map((bt) => {
                const Icon = TYPE_ICONS[bt];
                const active = type === bt;
                return (
                  <button
                    key={bt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setType(bt);
                      setTables(DEFAULT_TABLES[bt]);
                      setStep('menu');
                    }}
                    className={`flex flex-col items-center gap-2 rounded-xl border-2 p-5 text-center transition-colors ${
                      active ? 'border-primary-500 bg-primary-50' : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <Icon className="h-8 w-8 text-primary-600" aria-hidden />
                    <span className="font-medium text-slate-900">{typeLabel[bt]}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {step === 'menu' && type && (
          <section>
            <h1 className="text-2xl font-semibold text-slate-900">{t('quickSetup.menuTitle', 'How shall we add your menu?')}</h1>
            {hasMenu ? (
              <p className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800">
                {t('quickSetup.menuExists', { count: progress?.products ?? 0, defaultValue: 'Your menu already has {{count}} items.' })}
              </p>
            ) : (
              <div className="mt-6 space-y-3">
                {photoAvailable &&
                  choice(
                    menu === 'photo',
                    () => setMenu('photo'),
                    Camera,
                    t('quickSetup.menuPhoto', 'Upload a photo or PDF of my menu'),
                    t('quickSetup.menuPhotoHint', 'AI reads it; you check the list before saving.'),
                    photoFree ? t('quickSetup.firstFree', 'First one free') : undefined,
                  )}
                {choice(
                  menu === 'sample',
                  () => setMenu('sample'),
                  ListChecks,
                  t('quickSetup.menuSample', 'Start with a sample menu'),
                  t('quickSetup.menuSampleHint', {
                    count: sampleProductCount(type),
                    type: typeLabel[type],
                    defaultValue: '{{count}} typical {{type}} items to try orders with; edit prices later.',
                  }),
                )}
                {choice(
                  menu === 'manual',
                  () => setMenu('manual'),
                  PencilLine,
                  t('quickSetup.menuManual', 'I will type it myself'),
                )}
              </div>
            )}
            <div className="mt-8 flex items-center justify-between">
              <button type="button" onClick={() => setStep('type')} className="flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
                <ArrowLeft className="h-4 w-4" aria-hidden /> {t('quickSetup.back', 'Back')}
              </button>
              <Button onClick={() => setStep('tables')} size="lg">
                {t('quickSetup.next', 'Continue')}
              </Button>
            </div>
          </section>
        )}

        {step === 'tables' && (
          <section>
            <h1 className="text-2xl font-semibold text-slate-900">{t('quickSetup.tablesTitle', 'How many tables do you have?')}</h1>
            {hasTables ? (
              <p className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800">
                {t('quickSetup.tablesExist', { count: progress?.tables ?? 0, defaultValue: 'You already have {{count}} tables.' })}
              </p>
            ) : (
              <>
                <p className="mt-1 text-slate-600">
                  {t('quickSetup.tablesHint', 'Each table gets its own QR menu code. Choose 0 if you only do takeaway or delivery.')}
                </p>
                <div className="mt-8 flex items-center justify-center gap-6">
                  <button
                    type="button"
                    onClick={() => setTables((n) => Math.max(0, n - 1))}
                    className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-700 hover:border-slate-400"
                    aria-label={t('quickSetup.fewer', 'Fewer')}
                  >
                    <Minus className="h-6 w-6" aria-hidden />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_TABLES}
                    value={tables}
                    onChange={(e) => setTables(Math.max(0, Math.min(MAX_TABLES, Number(e.target.value) || 0)))}
                    className="w-24 rounded-xl border-2 border-slate-200 py-3 text-center text-4xl font-semibold text-slate-900"
                    aria-label={t('quickSetup.tablesTitle', 'How many tables do you have?')}
                  />
                  <button
                    type="button"
                    onClick={() => setTables((n) => Math.min(MAX_TABLES, n + 1))}
                    className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-700 hover:border-slate-400"
                    aria-label={t('quickSetup.more', 'More')}
                  >
                    <Plus className="h-6 w-6" aria-hidden />
                  </button>
                </div>
              </>
            )}
            <div className="mt-10 flex items-center justify-between">
              <button type="button" onClick={() => setStep('menu')} className="flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
                <ArrowLeft className="h-4 w-4" aria-hidden /> {t('quickSetup.back', 'Back')}
              </button>
              <Button onClick={finish} isLoading={busy} disabled={isLoading} size="lg">
                {t('quickSetup.create', 'Set up my restaurant')}
              </Button>
            </div>
          </section>
        )}

        {step === 'done' && (
          <section className="text-center">
            <CheckCircle2 className="mx-auto h-16 w-16 text-green-600" aria-hidden />
            <h1 className="mt-4 text-2xl font-semibold text-slate-900">{t('quickSetup.doneTitle', 'Your restaurant is ready')}</h1>
            <ul className="mx-auto mt-4 max-w-sm space-y-1 text-left text-slate-700">
              {created.products > 0 && (
                <li>✓ {t('quickSetup.doneProducts', { count: created.products, defaultValue: '{{count}} menu items added' })}</li>
              )}
              {created.tables > 0 && (
                <li>✓ {t('quickSetup.doneTables', { count: created.tables, defaultValue: '{{count}} tables with QR codes' })}</li>
              )}
              <li>✓ {t('quickSetup.doneKitchen', 'Kitchen screen ready')}</li>
            </ul>
            <p className="mt-6 text-slate-600">
              {menu === 'photo' && !hasMenu
                ? t('quickSetup.nextPhoto', 'Next: upload your menu photo. Then place a test order.')
                : menu === 'manual' && !hasMenu
                  ? t('quickSetup.nextManual', 'Next: add a few items to your menu. Then place a test order.')
                  : t('quickSetup.nextOrder', 'Next: place a test order and watch it reach the kitchen.')}
            </p>
            <div className="mt-6 flex flex-col gap-3">
              {menu === 'photo' && !hasMenu ? (
                <Button size="lg" onClick={() => navigate('/admin/menu?import=photo', { replace: true })}>
                  {t('quickSetup.ctaPhoto', 'Upload menu photo')}
                </Button>
              ) : menu === 'manual' && !hasMenu ? (
                <Button size="lg" onClick={() => navigate('/admin/menu', { replace: true })}>
                  {t('quickSetup.ctaManual', 'Add menu items')}
                </Button>
              ) : (
                <Button size="lg" onClick={() => navigate('/pos?coach=1', { replace: true })}>
                  {t('quickSetup.ctaOrder', 'Place a test order')}
                </Button>
              )}
              <Button variant="ghost" onClick={() => navigate('/dashboard', { replace: true })}>
                {t('quickSetup.toDashboard', 'Go to dashboard')}
              </Button>
            </div>
          </section>
        )}

        <div className="mt-auto pt-10">
          <SupportPanel context="hızlı kurulum ekranı" />
        </div>
      </div>
    </div>
  );
}
