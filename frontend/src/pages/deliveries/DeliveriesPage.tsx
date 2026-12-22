import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bike, MapPin, Phone, CheckCircle2, Navigation, Banknote, CreditCard, UserX, UtensilsCrossed } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Spinner from '../../components/ui/Spinner';
import { useAuthStore } from '../../store/authStore';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useMealCards } from '../../hooks/useMealCards';
import MealCardPicker from '../../components/pos/MealCardPicker';
import { useCreatePayment } from '../../features/orders/ordersApi';
import { PaymentMethod, UserRole } from '../../types';
import {
  useCouriers,
  useCourierReport,
  useDeliveryAction,
  useDeliveryBoard,
  useMyDeliveries,
  type Courier,
  type DeliveryOrder,
} from '../../features/deliveries/deliveriesApi';
import {
  brandsOfItems,
  useCategoryBrandMap,
  useVirtualBrands,
} from '../../features/virtualBrands/virtualBrandsApi';
import BrandBadge from '../../components/virtualBrands/BrandBadge';

const courierName = (c: { firstName: string | null; lastName: string | null } | null) =>
  c ? `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() : '';

const mapsUrl = (address: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/**
 * Paket servis: staff see a three-column board (waiting for a courier, out
 * with a courier, delivered today) and assign / dispatch / settle; a courier
 * sees only their own runs with call, map and "on my way" / "delivered".
 */
export default function DeliveriesPage() {
  const role = useAuthStore((s) => s.user?.role);
  return role === UserRole.COURIER ? <CourierView /> : <BoardView role={role} />;
}

function BoardView({ role }: { role?: string }) {
  const { t } = useTranslation('deliveryOrders');
  const { data: orders, isLoading } = useDeliveryBoard();
  const { data: couriers = [] } = useCouriers();
  const canSeeReport = role === UserRole.ADMIN || role === UserRole.MANAGER;
  const { data: brands = [] } = useVirtualBrands();
  const categoryBrand = useCategoryBrandMap();
  const [brandFilter, setBrandFilter] = useState('');

  const columns = useMemo(() => {
    const list = (orders ?? []).filter(
      (o) =>
        !brandFilter ||
        brandsOfItems(o.orderItems, categoryBrand).some((b) => b.id === brandFilter),
    );
    return {
      waiting: list.filter((o) => !o.courierId && o.deliveryStatus !== 'DELIVERED'),
      out: list.filter((o) => o.courierId && o.deliveryStatus !== 'DELIVERED'),
      done: list.filter((o) => o.deliveryStatus === 'DELIVERED'),
    };
  }, [orders, brandFilter, categoryBrand]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-heading font-bold text-slate-900 flex items-center gap-2">
          <Bike className="h-7 w-7 text-primary-600" />
          {t('courier.title')}
        </h1>
        <p className="text-sm text-slate-500 mt-1">{t('courier.description')}</p>
        {brands.length > 0 && (
          <label className="mt-3 inline-flex items-center gap-2 text-sm text-slate-700">
            {t('courier.brandFilter')}
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
            >
              <option value="">{t('courier.allBrands')}</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Column title={t('courier.columns.waiting')} count={columns.waiting.length}>
            {columns.waiting.map((o) => (
              <DeliveryCard key={o.id} order={o} couriers={couriers} />
            ))}
          </Column>
          <Column title={t('courier.columns.out')} count={columns.out.length}>
            {columns.out.map((o) => (
              <DeliveryCard key={o.id} order={o} couriers={couriers} />
            ))}
          </Column>
          <Column title={t('courier.columns.done')} count={columns.done.length}>
            {columns.done.map((o) => (
              <DeliveryCard key={o.id} order={o} couriers={couriers} />
            ))}
          </Column>
        </div>
      )}

      {canSeeReport && <CourierReport />}
    </div>
  );
}

function Column({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const { t } = useTranslation('deliveryOrders');
  return (
    <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 min-h-[200px]">
      <h2 className="text-sm font-semibold text-slate-700 mb-3 flex items-center justify-between">
        {title}
        <span className="rounded-full bg-white border border-slate-200 px-2 text-xs">{count}</span>
      </h2>
      <div className="space-y-3">
        {count === 0 ? <p className="text-xs text-slate-400 py-6 text-center">{t('courier.emptyColumn')}</p> : children}
      </div>
    </div>
  );
}

function OrderHeader({ order }: { order: DeliveryOrder }) {
  const { t } = useTranslation('deliveryOrders');
  const formatPrice = useFormatCurrency();
  const categoryBrand = useCategoryBrandMap();
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">#{order.orderNumber}</p>
          <BrandBadge brands={brandsOfItems(order.orderItems, categoryBrand)} />
          <p className="text-xs text-slate-500">
            {t(`courier.kitchenStatus.${order.status}`, order.status)}
            {order.source ? ` · ${order.source}` : ''}
          </p>
        </div>
        <div className="text-right">
          <p className="font-bold tabular-nums">{formatPrice(order.finalAmount)}</p>
          <p className={order.remainingDue > 0 ? 'text-xs text-amber-700' : 'text-xs text-emerald-700'}>
            {order.remainingDue > 0
              ? t('courier.toCollect', { amount: formatPrice(order.remainingDue) })
              : t('courier.paid')}
          </p>
        </div>
      </div>
      {order.customerName && <p className="text-sm text-slate-800">{order.customerName}</p>}
      {order.customerPhone && (
        <a href={`tel:${order.customerPhone}`} className="flex items-center gap-1.5 text-sm text-primary-700">
          <Phone className="h-3.5 w-3.5" /> {order.customerPhone}
        </a>
      )}
      {order.deliveryAddress && (
        <a
          href={mapsUrl(order.deliveryAddress)}
          target="_blank"
          rel="noreferrer"
          className="flex items-start gap-1.5 text-sm text-slate-700 hover:text-primary-700"
        >
          <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>{order.deliveryAddress}</span>
        </a>
      )}
      {order.notes && <p className="text-xs italic text-slate-500">{order.notes}</p>}
    </>
  );
}

function DeliveryCard({ order, couriers }: { order: DeliveryOrder; couriers: Courier[] }) {
  const { t } = useTranslation('deliveryOrders');
  const { mutate: act, isPending } = useDeliveryAction();
  const { mutate: pay, isPending: isPaying } = useCreatePayment();
  const delivered = order.deliveryStatus === 'DELIVERED';
  const mealCards = useMealCards();
  const [pickingCard, setPickingCard] = useState(false);

  const settle = (method: PaymentMethod) =>
    pay({ orderId: order.id, amount: order.remainingDue, method });

  return (
    <Card className="p-0">
      <CardContent className="p-3 space-y-2">
        <OrderHeader order={order} />

        {!delivered && (
          <div className="flex items-center gap-2">
            <select
              aria-label={t('courier.assignLabel')}
              className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
              value={order.courierId ?? ''}
              disabled={isPending}
              onChange={(e) =>
                e.target.value
                  ? act({ kind: 'assign', orderId: order.id, courierId: e.target.value })
                  : act({ kind: 'unassign', orderId: order.id })
              }
            >
              <option value="">{t('courier.noCourier')}</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {courierName(c)}{c.openRuns ? ` (${c.openRuns})` : ''}
                </option>
              ))}
            </select>
            {order.courierId && order.deliveryStatus !== 'ON_THE_WAY' && (
              <Button size="sm" onClick={() => act({ kind: 'dispatch', orderId: order.id })} disabled={isPending}>
                <Navigation className="h-4 w-4 mr-1" /> {t('courier.dispatch')}
              </Button>
            )}
            {order.deliveryStatus === 'ON_THE_WAY' && (
              <Button size="sm" onClick={() => act({ kind: 'delivered', orderId: order.id })} disabled={isPending}>
                <CheckCircle2 className="h-4 w-4 mr-1" /> {t('courier.delivered')}
              </Button>
            )}
          </div>
        )}
        {couriers.length === 0 && !delivered && (
          <p className="flex items-center gap-1 text-xs text-slate-500">
            <UserX className="h-3.5 w-3.5" /> {t('courier.noCouriersHint')}
          </p>
        )}
        {order.courierId && (
          <p className="text-xs text-slate-500">
            {t('courier.withCourier', { name: courierName(order.courier) })}
            {order.deliveryStatus === 'ON_THE_WAY' ? ` · ${t('courier.onTheWay')}` : ''}
          </p>
        )}

        {delivered && order.remainingDue > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="flex-1" disabled={isPaying} onClick={() => settle(PaymentMethod.CASH)}>
              <Banknote className="h-4 w-4 mr-1" /> {t('courier.collectCash')}
            </Button>
            <Button size="sm" variant="outline" className="flex-1" disabled={isPaying} onClick={() => settle(PaymentMethod.CARD)}>
              <CreditCard className="h-4 w-4 mr-1" /> {t('courier.collectCard')}
            </Button>
            {mealCards.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                aria-expanded={pickingCard}
                disabled={isPaying}
                onClick={() => setPickingCard((open) => !open)}
              >
                <UtensilsCrossed className="h-4 w-4 mr-1" /> {t('courier.collectMealCard')}
              </Button>
            )}
            {pickingCard && (
              <MealCardPicker
                cards={mealCards}
                disabled={isPaying}
                onChange={(card) => settle(card as PaymentMethod)}
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CourierReport() {
  const { t } = useTranslation('deliveryOrders');
  const formatPrice = useFormatCurrency();
  const { data } = useCourierReport(true);
  const lines = data?.couriers ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('courier.report.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {lines.length === 0 ? (
          <p className="text-sm text-slate-500">{t('courier.report.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-2 pr-4">{t('courier.report.courier')}</th>
                  <th className="py-2 pr-4 text-right">{t('courier.report.runs')}</th>
                  <th className="py-2 pr-4 text-right">{t('courier.report.delivered')}</th>
                  <th className="py-2 pr-4 text-right">{t('courier.report.avgMinutes')}</th>
                  <th className="py-2 pr-4 text-right">{t('courier.report.total')}</th>
                  <th className="py-2 text-right">{t('courier.report.toHandIn')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.courierId ?? l.courierName} className="border-t border-slate-100">
                    <td className="py-2 pr-4">{l.courierName}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{l.runs}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{l.delivered}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{l.averageMinutes ?? '—'}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{formatPrice(l.totalAmount)}</td>
                    <td className="py-2 text-right tabular-nums font-semibold">{formatPrice(l.unpaidAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CourierView() {
  const { t } = useTranslation('deliveryOrders');
  const { data: runs, isLoading } = useMyDeliveries();
  const { mutate: act, isPending } = useDeliveryAction();
  const [showDone, setShowDone] = useState(false);
  const open = (runs ?? []).filter((r) => r.deliveryStatus !== 'DELIVERED');
  const done = (runs ?? []).filter((r) => r.deliveryStatus === 'DELIVERED');

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <h1 className="text-2xl font-heading font-bold text-slate-900 flex items-center gap-2">
        <Bike className="h-7 w-7 text-primary-600" /> {t('courier.myRuns')}
      </h1>
      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : open.length === 0 ? (
        <p className="text-sm text-slate-500 py-10 text-center">{t('courier.noRuns')}</p>
      ) : (
        open.map((o) => (
          <Card key={o.id}>
            <CardContent className="p-4 space-y-3">
              <OrderHeader order={o} />
              {o.deliveryStatus === 'ON_THE_WAY' ? (
                <Button className="w-full min-h-[52px]" disabled={isPending} onClick={() => act({ kind: 'delivered', orderId: o.id })}>
                  <CheckCircle2 className="h-5 w-5 mr-2" /> {t('courier.delivered')}
                </Button>
              ) : (
                <Button className="w-full min-h-[52px]" disabled={isPending} onClick={() => act({ kind: 'dispatch', orderId: o.id })}>
                  <Navigation className="h-5 w-5 mr-2" /> {t('courier.dispatch')}
                </Button>
              )}
            </CardContent>
          </Card>
        ))
      )}
      {done.length > 0 && (
        <div>
          <button type="button" className="text-sm text-primary-700" onClick={() => setShowDone((v) => !v)}>
            {t('courier.deliveredToday', { count: done.length })}
          </button>
          {showDone && (
            <div className="mt-2 space-y-2">
              {done.map((o) => (
                <Card key={o.id}><CardContent className="p-3 space-y-1"><OrderHeader order={o} /></CardContent></Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
