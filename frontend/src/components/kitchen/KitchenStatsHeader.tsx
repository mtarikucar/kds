import { Clock, RefreshCw, Users, AlertTriangle, Wifi, WifiOff, Maximize, Minimize } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Order } from '../../types';
import { calculateAverageWaitTime, countUrgentOrders, formatWaitTime, cn } from '../../lib/utils';
import Button from '../ui/Button';
import { useState, useEffect } from 'react';
import PageBand from '../layout/PageBand';
import { PageTitle } from '../layout/PageTitle';

interface KitchenStatsHeaderProps {
  orders: Order[];
  isConnected: boolean;
  onRefresh: () => void;
  isLoading: boolean;
  // Dark high-contrast theme for kiosk mode. Default false = today's look.
  kiosk?: boolean;
  // Kiosk-mode toggle. When provided, a Maximize/Minimize button is shown.
  onToggleKiosk?: () => void;
}

// Inline meta chips (active / avg wait / urgent). The 1s ticker lives HERE so
// the per-second wait/urgency recomputation re-renders only this tiny row,
// never the whole header (or the order columns below it).
const KitchenMetaChips = ({ orders, kiosk }: { orders: Order[]; kiosk: boolean }) => {
  const { t } = useTranslation('kitchen');
  const [, setTick] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(interval);
  }, []);

  const avgWait = formatWaitTime(calculateAverageWaitTime(orders));
  const urgentCount = countUrgentOrders(orders);

  const fact = 'inline-flex items-center gap-1.5 font-medium';
  const icon = 'h-4 w-4 opacity-70';

  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-sm', kiosk && 'text-neutral-200')}>
      <span className={fact} title={t('kitchen.stats.activeOrders')}>
        <Users className={icon} aria-hidden="true" />
        <span className="sr-only">{t('kitchen.stats.activeOrders')}: </span>
        <span className="tabular-nums">{orders.length}</span>
      </span>
      {orders.length > 0 && (
        <span className={fact} title={t('kitchen.stats.avgWaitTime')}>
          <Clock className={icon} aria-hidden="true" />
          <span className="sr-only">{t('kitchen.stats.avgWaitTime')}: </span>
          <span className="tabular-nums">{avgWait}</span>
        </span>
      )}
      {urgentCount > 0 && (
        <span
          className="inline-flex items-center gap-1 rounded-chip bg-pink-600 px-2 py-0.5 font-semibold text-white"
          title={t('kitchen.stats.urgentOrders')}
        >
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{t('kitchen.stats.urgentOrders')}: </span>
          <span className="tabular-nums">{urgentCount}</span>
        </span>
      )}
    </div>
  );
};

const KitchenStatsHeader = ({
  orders,
  isConnected,
  onRefresh,
  isLoading,
  kiosk = false,
  onToggleKiosk,
}: KitchenStatsHeaderProps) => {
  const { t } = useTranslation('kitchen');

  const controls = (
    <>
      <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium">
        {isConnected ? <Wifi className="h-4 w-4 opacity-70" aria-hidden /> : <WifiOff className="h-4 w-4" aria-hidden />}
        <span className="max-sm:sr-only">
          {isConnected ? t('kitchen.connected') : t('kitchen.disconnected')}
        </span>
      </span>

      {/* Refresh Button */}
      <Button
        variant="outline"
        size="sm"
        onClick={onRefresh}
        isLoading={isLoading}
        className="gap-1.5"
      >
        <RefreshCw className="h-4 w-4" />
        <span className="hidden md:inline">{t('common:buttons.refresh')}</span>
      </Button>

      {/* Kiosk-mode Toggle */}
      {onToggleKiosk && (
        <Button
          variant="outline"
          size="sm"
          onClick={onToggleKiosk}
          className="gap-1.5"
          aria-label={
            kiosk
              ? t('kitchen.exitKiosk', 'Kiosk modundan çık')
              : t('kitchen.enterKiosk', 'Kiosk modu')
          }
          title={
            kiosk
              ? t('kitchen.exitKiosk', 'Kiosk modundan çık')
              : t('kitchen.enterKiosk', 'Kiosk modu')
          }
        >
          {kiosk ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          <span className="hidden md:inline">
            {kiosk
              ? t('kitchen.exitKiosk', 'Kiosk modundan çık')
              : t('kitchen.enterKiosk', 'Kiosk modu')}
          </span>
        </Button>
      )}
    </>
  );

  return (
    <div className={cn('flex-shrink-0', kiosk && 'mb-3 md:mb-4')}>
      {kiosk ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <PageTitle>{t('kitchen.title')}</PageTitle>
            <KitchenMetaChips orders={orders} kiosk />
          </div>
          <div className="flex items-center gap-2 md:gap-3">{controls}</div>
        </div>
      ) : (
        <PageBand
          at="kitchen"
          title={t('kitchen.title')}
          summary={<KitchenMetaChips orders={orders} kiosk={false} />}
          actions={controls}
        />
      )}

      {/* Escalated disconnect bar — a full-width amber alert that the polling
          fallback is keeping the board fresh while the live socket is down.
          Far harder to miss than the small status pill. */}
      {!isConnected && (
        <div
          role="alert"
          className={cn(
            'flex items-center gap-2 px-4 py-2.5 mb-3 rounded-lg text-sm font-medium border',
            kiosk
              ? 'bg-amber-500/20 border-amber-500 text-amber-200'
              : 'bg-amber-100 border-amber-300 text-amber-900'
          )}
        >
          <WifiOff className="h-4 w-4 flex-shrink-0" />
          <span>
            {t(
              'kitchen.socketDownBanner',
              'Canlı bağlantı kesildi — pano her ~10 sn yenileniyor'
            )}
          </span>
        </div>
      )}
    </div>
  );
};

export default KitchenStatsHeader;
