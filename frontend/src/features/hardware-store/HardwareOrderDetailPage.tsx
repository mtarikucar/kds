import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useGetHardwareOrder, type ShippingAddress } from './storeApi';
import { formatAddress } from './formatAddress';
import PartnerBadge from '../print3d/PartnerBadge';
import { formatCurrency } from '../../lib/utils';
import { PageTitle } from '../../components/layout/PageTitle';

/**
 * v2.8.84 — single hardware order view.
 *
 * Pulls GET /v1/hardware-orders/:id (HardwareOrdersService.findOne,
 * compound (id, tenantId) WHERE — IDOR-safe). Renders items, totals,
 * shipping address, installation status, and shipment tracking when
 * available.
 */

export default function HardwareOrderDetailPage() {
  const { t } = useTranslation('hardware');
  const { id } = useParams<{ id: string }>();
  const { data: order, isLoading, error } = useGetHardwareOrder(id);

  if (isLoading) {
    return <div className="p-6 text-sm text-gray-500">{t('orderDetail.loading')}</div>;
  }

  if (error || !order) {
    return (
      <div className="p-6">
        <div className="rounded border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {t('orderDetail.notFound')}
        </div>
        <Link
          to="/admin/store?tab=orders"
          className="mt-4 inline-block text-sm text-blue-600 hover:underline"
        >
          {t('orderDetail.backToList')}
        </Link>
      </div>
    );
  }

  const fmt = (cents: number) =>
    formatCurrency(cents / 100, order.currency);
  const date = new Date(order.createdAt).toLocaleString('tr-TR');

  return (
    <div className="space-y-4">
      <Link
        to="/admin/store?tab=orders"
        className="inline-block text-sm text-blue-600 hover:underline"
      >
        {t('orderDetail.backToList')}
      </Link>

      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <PageTitle>{t('orderDetail.orderNo', { id: order.id.slice(0, 8) })}</PageTitle>
          <p className="mt-1 text-sm text-gray-500">{date}</p>
          {order.paymentRef && (
            <p className="mt-1 text-xs text-gray-500">
              {t('orderDetail.paymentRef')} <code className="rounded bg-gray-100 px-1">{order.paymentRef}</code>
            </p>
          )}
        </div>
        <div className="text-right">
          <div className="text-3xl font-semibold">{fmt(order.totalCents)}</div>
          <div className="mt-1 text-sm">
            <span className="rounded-chip bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700">
              {t(`orderStatus.${order.status}`, order.status)}
            </span>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="space-y-2 rounded border bg-white p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">{t('orderDetail.products')}</h2>
          {order.items.length === 0 && order.print3dJob ? (
            // v3.7.0 — a service-only print3d order has no HardwareOrderItem
            // rows; the job record (Görev 9's include) carries the item
            // names, photos and count instead. A customer who paid must not
            // land on a blank table.
            <div className="space-y-2" data-testid="print3d-order-block">
              <h3 className="text-sm font-semibold">{t('print3d.order.blockTitle')}</h3>
              <p className="text-xs text-gray-500">
                {t('print3d.order.itemLine', { count: order.print3dJob.itemCount })}
              </p>
              <ul className="divide-y text-sm">
                {order.print3dJob.items.map((it) => (
                  <li key={`${it.position}-${it.productName}`} className="flex items-center gap-2 py-2">
                    {it.productImageUrl && (
                      <img src={it.productImageUrl} alt="" className="h-8 w-8 rounded object-cover" />
                    )}
                    <span>{it.productName}</span>
                  </li>
                ))}
              </ul>
              <PartnerBadge url="https://figurunica.com" />
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th className="py-1">{t('orderDetail.col.product')}</th>
                  <th className="py-1">{t('orderDetail.col.type')}</th>
                  <th className="py-1 text-right">{t('orderDetail.col.qty')}</th>
                  <th className="py-1 text-right">{t('orderDetail.col.unit')}</th>
                  <th className="py-1 text-right">{t('orderDetail.col.total')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {order.items.map((it) => (
                  <tr key={it.id}>
                    <td className="py-2">
                      <div className="font-medium">{it.name}</div>
                      <div className="text-xs text-gray-500">{t('orderDetail.sku')} {it.sku}</div>
                      {it.serials.length > 0 && (
                        <div className="mt-1 text-xs text-gray-500">
                          {t('orderDetail.serial')} {it.serials.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2 text-xs">
                      {it.acquisition === 'rent' ? t('orderDetail.acquisitionRent') : t('orderDetail.acquisitionBuy')}
                    </td>
                    <td className="py-2 text-right">{it.qty}</td>
                    <td className="py-2 text-right">{fmt(it.unitCents)}</td>
                    <td className="py-2 text-right font-medium">
                      {fmt(it.unitCents * it.qty)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="mt-3 space-y-1 border-t pt-3 text-sm">
            <Row label={t('orderDetail.subtotal')} value={fmt(order.subtotalCents)} />
            {order.taxCents > 0 && <Row label={t('orderDetail.tax')} value={fmt(order.taxCents)} />}
            {order.shippingCents > 0 && <Row label={t('orderDetail.shipping')} value={fmt(order.shippingCents)} />}
            <Row label={t('orderDetail.grandTotal')} value={fmt(order.totalCents)} bold />
          </div>
        </section>

        <aside className="space-y-4">
          <AddressBox title={t('orderDetail.shippingAddress')} address={order.shippingAddress} />

          {order.installation && (
            <div className="rounded border bg-white p-4">
              <h3 className="text-sm font-semibold">{t('orderDetail.installation')}</h3>
              <p className="mt-1 text-xs text-gray-600">
                {order.installation === 'requested'
                  ? t('installation.requestedDetail')
                  : order.installation === 'scheduled'
                    ? t('installation.scheduledDetail')
                    : order.installation === 'done'
                      ? t('installation.doneDetail')
                      : order.installation}
              </p>
            </div>
          )}

          {order.shipments.length > 0 && (
            <div className="rounded border bg-white p-4">
              <h3 className="text-sm font-semibold">{t('orderDetail.shipment')}</h3>
              <ul className="mt-2 space-y-2 text-xs">
                {order.shipments.map((s) => (
                  <li key={s.id} className="rounded border p-2">
                    <div className="font-medium uppercase">{s.carrier}</div>
                    {s.trackingNo && <div className="text-gray-600">{t('orderDetail.tracking')} {s.trackingNo}</div>}
                    <div className="text-gray-500">{t('orderDetail.shipmentStatus')} {s.status}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${bold ? 'border-t pt-2 font-semibold' : ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function AddressBox({
  title,
  address,
}: {
  title: string;
  address: ShippingAddress | string | null;
}) {
  if (!address) return null;
  const lines = formatAddress(address);
  if (lines.length === 0) return null;
  return (
    <div className="rounded border bg-white p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="mt-2 space-y-0.5 text-xs text-gray-700">
        {lines.map((l, i) => (
          <div key={i}>{l}</div>
        ))}
      </div>
    </div>
  );
}
