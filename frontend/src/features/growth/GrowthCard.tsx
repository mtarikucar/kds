import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import GrowthMove from './GrowthMove';
import { isNativeApp } from '../../lib/native/platform';
import { useGrowth } from './useGrowth';

/** The top suggestions on the plain dashboard. Renders nothing when there are none. */
export default function GrowthCard() {
  const { t } = useTranslation('grow');
  const { next } = useGrowth();
  // The phone app has no growth page to lead to.
  if (next.length === 0 || isNativeApp()) return null;
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">{t('title')}</h2>
        <Link to="/admin/grow" className="text-sm font-medium text-primary-700 hover:underline">
          {t('all')}
        </Link>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {next.map((item) => (
          <GrowthMove key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}
