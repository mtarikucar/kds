import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarClock } from 'lucide-react';
import { useEntitlements } from '../../contexts/SubscriptionContext';
import { isNativeApp } from '../../lib/native/platform';
import { formatCents } from '../../features/licensing/licensingApi';

/**
 * The one global billing banner.
 *
 * It appears only for states with a deadline: a renewal coming up, a licence
 * that has lapsed, the 14-day trial ending in the next few days, and a
 * restaurant whose trial ended without a package (since 18 Dec there is no
 * free package, so the server refuses its writes with PACKAGE_REQUIRED until
 * it buys one). An active package is not urgent and stays off this bar.
 */
const RenewalBanner = () => {
  const { t } = useTranslation('licensing');
  const navigate = useNavigate();
  const { license, renewal, isLoading, hasFeature, snapshot } =
    useEntitlements();

  if (isLoading) return null;

  // The phone app sells nothing: it says why saving fails, and no more
  // (features/nativeApp/appPages.ts).
  if (isNativeApp()) {
    const locked =
      license.status === 'expired' ||
      (license.status === 'none' && !!snapshot && !snapshot.trial && !hasFeature('coreAccess'));
    return locked ? (
      <p role="status" className="flex w-full items-center gap-2 bg-red-600 px-4 py-2 text-sm font-medium text-white">
        <AlertTriangle size={16} aria-hidden />
        {t('mobile:locked')}
      </p>
    ) : null;
  }

  if (license.status === 'expired') {
    return (
      <button
        onClick={() => navigate('/admin/license')}
        className="flex w-full items-center gap-2 bg-red-600 px-4 py-2 text-sm font-medium text-white"
      >
        <AlertTriangle size={16} />
        {t('license.status.expired')} — {t('license.renewCta')}
      </button>
    );
  }

  if (renewal) {
    return (
      <button
        onClick={() => navigate(`/admin/license/renewal/${renewal.cycleId}`)}
        className="flex w-full items-center gap-2 bg-amber-300 px-4 py-2 text-sm font-medium text-slate-900"
      >
        <CalendarClock size={16} />
        {t('renewal.body', {
          total: formatCents(renewal.totalCents, renewal.currency),
          days: renewal.daysLeft,
        })}
      </button>
    );
  }

  if (license.status === 'none' && snapshot) {
    const trial = snapshot.trial ?? null;
    if (!trial && !hasFeature('coreAccess')) {
      return (
        <button
          data-testid="package-required-banner"
          onClick={() => navigate('/admin/store')}
          className="flex w-full items-center gap-2 bg-red-600 px-4 py-2 text-sm font-medium text-white"
        >
          <AlertTriangle size={16} />
          {t('packages.lockedBanner')}
        </button>
      );
    }
    if (trial && trial.daysLeft <= 3) {
      return (
        <button
          data-testid="trial-ending-banner"
          onClick={() => navigate('/admin/store')}
          className="flex w-full items-center gap-2 bg-amber-300 px-4 py-2 text-sm font-medium text-slate-900"
        >
          <CalendarClock size={16} />
          {t('packages.trialEndingBanner', { count: trial.daysLeft })}
        </button>
      );
    }
  }

  return null;
};

export default RenewalBanner;
