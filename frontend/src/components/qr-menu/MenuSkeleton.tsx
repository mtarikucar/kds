import { useTranslation } from 'react-i18next';
import { DEFAULT_MENU_COLORS } from '../../features/qr-menu/theme';

/** The menu's shape in grey, so the page does not jump when it arrives. */
export default function MenuSkeleton() {
  const { t } = useTranslation('common');
  const bone = 'rounded bg-black/[0.07]';
  return (
    <div
      role="status"
      aria-label={t('app.loading')}
      data-testid="menu-skeleton"
      className="min-h-screen"
      style={{ backgroundColor: DEFAULT_MENU_COLORS.backgroundColor }}
    >
      <div className="animate-pulse motion-reduce:animate-none">
        <div className="h-36 bg-black/[0.07]" />
        <div className="flex h-12 items-center gap-4 bg-white px-4">
          {[64, 88, 72].map((w) => (
            <div key={w} className={`${bone} h-4`} style={{ width: w }} />
          ))}
        </div>
        <div className="p-4">
          <div className={`${bone} mt-2 h-6 w-32`} />
        </div>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex gap-4 border-b border-black/5 bg-white p-4">
            <div className="flex-1 space-y-2.5">
              <div className={`${bone} h-5 w-2/3`} />
              <div className={`${bone} h-4 w-full`} />
              <div className={`${bone} h-4 w-16`} />
            </div>
            <div className={`${bone} h-24 w-24`} />
          </div>
        ))}
      </div>
    </div>
  );
}
