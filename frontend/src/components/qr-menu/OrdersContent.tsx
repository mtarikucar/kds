import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';
import { Clock, ChefHat, CheckCircle2, Utensils, User, Receipt, RefreshCcw, ChevronDown, ChevronUp, ShoppingBag, ArrowLeft, CreditCard, Banknote, X, Gift } from 'lucide-react';
import { Order, OrderItem } from '../../types';
import { formatCurrency, cn } from '../../lib/utils';
import { MenuSettings } from '../../pages/qr-menu/QRMenuLayout';
import { useCartStore } from '../../store/cartStore';
import OrderStatusTimeline from './OrderStatusTimeline';

/**
 * How the guest will settle when asking for the bill. CARD tells the waiter
 * to bring the restaurant's own card terminal (physical POS) to the table,
 * so card payment works with no online-payment account at all.
 */
export type BillPaymentMethod = 'CARD' | 'CASH' | 'POINTS';

interface OrdersContentProps {
  orders: Order[];
  settings: MenuSettings;
  tenantId: string | undefined;
  tableId: string | null;
  onCallWaiter: () => void;
  onRequestBill: (paymentMethod?: BillPaymentMethod) => void;
  onPayNow?: () => void;
  onBrowseMenu: () => void;
  /**
   * The tenant's own currency. REQUIRED, with no default: this used to be
   * optional and defaulted to 'TRY', which meant both pages that render this
   * component silently showed a UZS restaurant's totals in Turkish lira. A
   * caller that cannot say what money it is showing is a bug, so let the
   * compiler say so instead of guessing.
   */
  currency: string;
}

const OrdersContent: React.FC<OrdersContentProps> = ({
  orders,
  settings,
  tenantId,
  tableId,
  onCallWaiter,
  onRequestBill,
  onPayNow,
  onBrowseMenu,
  currency,
}) => {
  const { t } = useTranslation('common');
  const addItem = useCartStore(state => state.addItem);
  // Both /waiter-requests and /bill-requests refuse a request that carries no
  // tableId ("ambiguous across branches"), so without a table these buttons
  // were a one-way trip to an error toast. Offer them only when the guest
  // arrived through a table QR, and say what would make them work.
  const tableRequired = !tableId;
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [reorderingOrderId, setReorderingOrderId] = useState<string | null>(null);
  const [billChooserOpen, setBillChooserOpen] = useState(false);
  const chooseBill = (method: BillPaymentMethod) => {
    setBillChooserOpen(false);
    onRequestBill(method);
  };

  const toggleOrderExpanded = (orderId: string) => {
    const newExpanded = new Set(expandedOrders);
    if (newExpanded.has(orderId)) {
      newExpanded.delete(orderId);
    } else {
      newExpanded.add(orderId);
    }
    setExpandedOrders(newExpanded);
  };

  const handleReorder = async (order: Order) => {
    if (!order.orderItems) return;

    setReorderingOrderId(order.id);

    // Review C3 (money): combos are STORED as a 0₺ parent row + child rows
    // that carry the money. Looping every row re-added the parent at its raw
    // menu price AND each child at full menu price — roughly a 2× charge on
    // reorder. Minimal safe fix: skip combo parents (productType COMBO, or
    // any row other rows reference as parent) and all child rows, and tell
    // the guest combos must be re-picked from the menu.
    const parentIds = new Set(
      order.orderItems
        .map((item) => item.parentOrderItemId)
        .filter((id): id is string => !!id),
    );
    let skippedCombo = false;

    for (const item of order.orderItems) {
      if (!item.product) continue;

      const isComboParent =
        item.product.productType === 'COMBO' || parentIds.has(item.id);
      const isComboChild = !!item.parentOrderItemId;
      if (isComboParent || isComboChild) {
        skippedCombo = true;
        continue;
      }

      // Convert order item modifiers to cart modifiers format
      const cartModifiers = item.modifiers?.map(mod => ({
        id: mod.modifierId,
        name: mod.modifier?.name || mod.modifier?.displayName || '',
        displayName: mod.modifier?.displayName || '',
        priceAdjustment: mod.modifier?.priceAdjustment || 0,
        quantity: mod.quantity || 1,
      })) || [];

      // Review C3: re-add at the CHARGED unit price from the order row (falls
      // back to the current menu price only when the row lacks it). Using
      // item.product.price over-showed campaign-discounted items. Number():
      // Prisma Decimal serializes as a string.
      const chargedUnitPrice =
        item.unitPrice != null ? Number(item.unitPrice) : Number(item.product.price);

      addItem(
        { ...item.product, price: chargedUnitPrice },
        item.quantity,
        cartModifiers,
        item.notes || undefined,
      );
    }

    if (skippedCombo) {
      toast.info(
        t(
          'orders.reorderComboSkipped',
          'Combo items were skipped — please add them from the menu again.',
        ),
      );
    }

    // Simulate a slight delay for feedback
    setTimeout(() => {
      setReorderingOrderId(null);
    }, 800);
  };

  const getStatusInfo = (status: string) => {
    switch (status) {
      case 'PENDING_APPROVAL':
        return {
          icon: Clock,
          color: 'text-yellow-600',
          bg: 'bg-yellow-50',
          border: 'border-yellow-200',
          label: t('orderStatus.pendingApproval', 'Awaiting Approval'),
          pulse: true,
        };
      case 'PENDING':
        return {
          icon: Clock,
          color: 'text-blue-600',
          bg: 'bg-blue-50',
          border: 'border-blue-200',
          label: t('orderStatus.pending', 'Confirmed'),
          pulse: true,
        };
      case 'PREPARING':
        return {
          icon: ChefHat,
          color: 'text-orange-600',
          bg: 'bg-orange-50',
          border: 'border-orange-200',
          label: t('orderStatus.preparing', 'Preparing'),
          pulse: true,
        };
      case 'READY':
        return {
          icon: CheckCircle2,
          color: 'text-green-600',
          bg: 'bg-green-50',
          border: 'border-green-200',
          label: t('orderStatus.ready', 'Ready'),
          pulse: false,
        };
      case 'SERVED':
        return {
          icon: Utensils,
          color: 'text-purple-600',
          bg: 'bg-purple-50',
          border: 'border-purple-200',
          label: t('orderStatus.served', 'Served'),
          pulse: false,
        };
      default:
        return {
          icon: Clock,
          color: 'text-slate-600',
          bg: 'bg-slate-50',
          border: 'border-slate-200/60',
          label: status,
          pulse: false,
        };
    }
  };

  const isActiveOrder = (status: string) => {
    return ['PENDING_APPROVAL', 'PENDING', 'PREPARING', 'READY'].includes(status);
  };

  // Separate active and past orders
  const activeOrders = orders.filter(o => isActiveOrder(o.status));
  const pastOrders = orders.filter(o => !isActiveOrder(o.status));

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 lg:py-8 mb-20 md:mb-0">
      <div className="max-w-2xl mx-auto">
        {/* Back to Menu Button */}
        <motion.button
          onClick={onBrowseMenu}
          // py-3 -my-3 grows the hit box to 44px without moving the label.
          className="flex items-center gap-2 py-3 -my-3 text-sm text-slate-500 hover:text-slate-700 mb-4 transition-colors"
          whileTap={{ scale: 0.98 }}
        >
          <ArrowLeft className="h-4 w-4 rtl-flip" />
          {t('cart.continueShopping', 'Continue Shopping')}
        </motion.button>

        {/* Quick Actions */}
        <div className={cn(
          "grid gap-3 mb-6",
          onPayNow ? "grid-cols-3" : "grid-cols-2",
        )}>
          <motion.button
            onClick={onCallWaiter}
            disabled={tableRequired}
            aria-describedby={tableRequired ? 'qr-table-required-hint' : undefined}
            className={cn(
              'bg-white rounded-2xl shadow-md p-4 flex flex-col items-center gap-2 transition-all duration-200',
              tableRequired ? 'opacity-50 cursor-not-allowed' : 'hover:shadow-lg',
            )}
            whileTap={tableRequired ? undefined : { scale: 0.95 }}
            whileHover={tableRequired ? undefined : { scale: 1.02 }}
          >
            <div className="p-3 rounded-full" style={{ backgroundColor: `${settings.primaryColor}15` }}>
              <User className="h-5 w-5" style={{ color: settings.primaryColor }} />
            </div>
            <span className="font-semibold text-slate-900 text-center text-xs">
              {t('waiter.call', 'Call Waiter')}
            </span>
          </motion.button>
          <motion.button
            onClick={() => setBillChooserOpen(true)}
            disabled={tableRequired}
            aria-expanded={billChooserOpen}
            aria-describedby={tableRequired ? 'qr-table-required-hint' : undefined}
            className={cn(
              'bg-white rounded-2xl shadow-md p-4 flex flex-col items-center gap-2 transition-all duration-200',
              tableRequired ? 'opacity-50 cursor-not-allowed' : 'hover:shadow-lg',
            )}
            whileTap={tableRequired ? undefined : { scale: 0.95 }}
            whileHover={tableRequired ? undefined : { scale: 1.02 }}
          >
            <div className="p-3 rounded-full" style={{ backgroundColor: `${settings.secondaryColor}15` }}>
              <Receipt className="h-5 w-5" style={{ color: settings.secondaryColor }} />
            </div>
            <span className="font-semibold text-slate-900 text-center text-xs">
              {t('bill.request', 'Request Bill')}
            </span>
          </motion.button>
          {onPayNow && (
            <motion.button
              onClick={onPayNow}
              className="bg-white rounded-2xl shadow-md p-4 flex flex-col items-center gap-2 hover:shadow-lg transition-all duration-200 ring-2 ring-indigo-500/20"
              whileTap={{ scale: 0.95 }}
              whileHover={{ scale: 1.02 }}
            >
              <div className="p-3 rounded-full bg-indigo-50">
                <CreditCard className="h-5 w-5 text-indigo-600" />
              </div>
              <span className="font-semibold text-slate-900 text-center text-xs">
                {t('payment.payNow', 'Pay Now')}
              </span>
            </motion.button>
          )}
        </div>

        {billChooserOpen && !tableRequired && (
          <div
            role="group"
            aria-label={t('bill.howToPay', 'How will you pay?')}
            className="bg-white rounded-2xl shadow-md p-4 -mt-2 mb-6"
          >
            <div className="flex items-center justify-between mb-3">
              <p className="font-semibold text-slate-900 text-sm">
                {t('bill.howToPay', 'How will you pay?')}
              </p>
              <button
                type="button"
                onClick={() => setBillChooserOpen(false)}
                className="p-2 -m-2 text-slate-400 hover:text-slate-600"
                aria-label={t('app.close', 'Close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => chooseBill('CARD')}
                className="rounded-xl border border-slate-200 p-3 flex flex-col items-center gap-1.5 hover:bg-slate-50"
              >
                <CreditCard className="h-5 w-5" style={{ color: settings.primaryColor }} />
                <span className="text-sm font-semibold text-slate-900">
                  {t('bill.payByCard', 'Card')}
                </span>
                <span className="text-[11px] text-slate-500 text-center leading-tight">
                  {t('bill.payByCardHint', 'The waiter brings the card machine')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => chooseBill('CASH')}
                className="rounded-xl border border-slate-200 p-3 flex flex-col items-center gap-1.5 hover:bg-slate-50"
              >
                <Banknote className="h-5 w-5" style={{ color: settings.secondaryColor }} />
                <span className="text-sm font-semibold text-slate-900">
                  {t('bill.payByCash', 'Cash')}
                </span>
                <span className="text-[11px] text-slate-500 text-center leading-tight">
                  {t('bill.payByCashHint', 'The waiter brings the bill')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => chooseBill('POINTS')}
                className="col-span-2 rounded-xl border border-slate-200 p-3 flex items-center justify-center gap-2 hover:bg-slate-50"
              >
                <Gift className="h-5 w-5" style={{ color: settings.primaryColor }} />
                <span className="text-sm font-semibold text-slate-900">
                  {t('bill.payByPoints', 'With my points')}
                </span>
                <span className="text-[11px] text-slate-500 leading-tight">
                  {t('bill.payByPointsHint', 'Your points come off the bill, pay the rest')}
                </span>
              </button>
            </div>
          </div>
        )}

        {tableRequired && (
          <p
            id="qr-table-required-hint"
            className="text-xs text-slate-500 text-center -mt-4 mb-6"
          >
            {t(
              'orders.tableRequiredForActions',
              'Scan the table QR code to call a waiter or request the bill.',
            )}
          </p>
        )}

        {/* Orders List */}
        {orders.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-2xl shadow-md p-8 text-center"
          >
            <motion.div
              animate={{ y: [0, -5, 0] }}
              transition={{ repeat: Infinity, duration: 2 }}
            >
              <ShoppingBag className="h-16 w-16 text-slate-300 mx-auto mb-4" />
            </motion.div>
            <h2 className="text-xl font-semibold text-slate-700 mb-2">
              {t('orders.noOrders', 'No orders yet')}
            </h2>
            <p className="text-slate-500 mb-6">
              {t('orders.noOrdersDescription', 'Start by browsing our menu')}
            </p>
            <motion.button
              onClick={onBrowseMenu}
              className="px-6 py-3 rounded-xl font-semibold text-white transition-all"
              style={{ backgroundColor: settings.primaryColor }}
              whileTap={{ scale: 0.95 }}
              whileHover={{ scale: 1.05 }}
            >
              {t('common.browseMenu', 'Browse Menu')}
            </motion.button>
          </motion.div>
        ) : (
          <div className="space-y-6">
            {/* Active Orders Section */}
            {activeOrders.length > 0 && (
              <div>
                <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3 px-1">
                  {t('orders.activeOrders', 'Active Orders')}
                </h2>
                <div className="space-y-4">
                  {activeOrders.map((order, index) => {
                    const statusInfo = getStatusInfo(order.status);
                    const StatusIcon = statusInfo.icon;
                    const isExpanded = expandedOrders.has(order.id);

                    return (
                      <motion.div
                        key={order.id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: index * 0.1 }}
                        className="bg-white rounded-2xl shadow-md overflow-hidden"
                      >
                        {/* Order Header with Status */}
                        <div className={cn('p-4 border-b', statusInfo.border, statusInfo.bg)}>
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                              <div className="relative">
                                <StatusIcon className={cn('h-5 w-5', statusInfo.color)} />
                                {statusInfo.pulse && (
                                  <span className="absolute inset-0 animate-ping">
                                    <StatusIcon className={cn('h-5 w-5', statusInfo.color, 'opacity-50')} />
                                  </span>
                                )}
                              </div>
                              <span className={cn('font-semibold', statusInfo.color)}>
                                {statusInfo.label}
                              </span>
                            </div>
                            <span className="text-sm text-slate-600 font-mono">
                              #{order.orderNumber}
                            </span>
                          </div>

                          {/* Status Timeline */}
                          <OrderStatusTimeline
                            currentStatus={order.status}
                            primaryColor={settings.primaryColor}
                            compact
                          />
                        </div>

                        {/* Order Items */}
                        <div className="p-4">
                          <button
                            onClick={() => toggleOrderExpanded(order.id)}
                            className="w-full flex items-center justify-between text-left"
                          >
                            <span className="text-sm text-slate-600">
                              {t('cart.itemCount', { count: order.orderItems?.length || 0 })}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4 text-slate-400" />
                            ) : (
                              <ChevronDown className="h-4 w-4 text-slate-400" />
                            )}
                          </button>

                          <AnimatePresence>
                            {isExpanded && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden"
                              >
                                <div className="mt-3 space-y-2">
                                  {order.orderItems?.map(item => (
                                    <div key={item.id} className="flex justify-between items-start py-2 border-b border-slate-100 last:border-0">
                                      <div className="flex-1">
                                        <span className="font-medium text-slate-900">
                                          {item.quantity}x {item.product?.name}
                                        </span>
                                        {item.modifiers && item.modifiers.length > 0 && (
                                          <div className="text-xs text-slate-500 mt-0.5">
                                            {item.modifiers.map(m => m.modifier?.displayName || '').filter(Boolean).join(', ')}
                                          </div>
                                        )}
                                      </div>
                                      <span className="text-sm font-semibold text-slate-600">
                                        {formatCurrency(item.subtotal || 0, currency)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* Total */}
                          <div className="flex justify-between font-bold mt-3 pt-3 border-t">
                            <span>{t('cart.total', 'Total')}</span>
                            <span style={{ color: settings.primaryColor }}>
                              {formatCurrency(order.totalAmount, currency)}
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Past Orders Section */}
            {pastOrders.length > 0 && (
              <div>
                <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3 px-1">
                  {t('orders.pastOrders', 'Past Orders')}
                </h2>
                <div className="space-y-4">
                  {pastOrders.map((order, index) => {
                    const statusInfo = getStatusInfo(order.status);
                    const isExpanded = expandedOrders.has(order.id);
                    const isReordering = reorderingOrderId === order.id;

                    return (
                      <motion.div
                        key={order.id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: index * 0.1 }}
                        className="bg-white rounded-2xl shadow-sm overflow-hidden border border-slate-100"
                      >
                        {/* Order Header */}
                        <div className="p-4 flex items-center justify-between">
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-sm font-mono text-slate-600">
                                #{order.orderNumber}
                              </span>
                              <span className={cn(
                                'text-xs px-2 py-0.5 rounded-full',
                                statusInfo.bg,
                                statusInfo.color
                              )}>
                                {statusInfo.label}
                              </span>
                            </div>
                            <span className="text-xs text-slate-500">
                              {new Date(order.createdAt).toLocaleString()}
                            </span>
                          </div>

                          {/* Reorder Button */}
                          <motion.button
                            onClick={() => handleReorder(order)}
                            disabled={isReordering}
                            className={cn(
                              'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all',
                              isReordering
                                ? 'bg-green-100 text-green-700'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            )}
                            whileTap={{ scale: 0.95 }}
                          >
                            <RefreshCcw className={cn('h-4 w-4', isReordering && 'animate-spin')} />
                            {isReordering
                              ? t('orders.adding', 'Adding...')
                              : t('orders.reorder', 'Reorder')
                            }
                          </motion.button>
                        </div>

                        {/* Expandable Items */}
                        <button
                          onClick={() => toggleOrderExpanded(order.id)}
                          className="w-full px-4 py-2 flex items-center justify-between bg-slate-50 text-sm text-slate-600 hover:bg-slate-100 transition-colors"
                        >
                          <span>
                            {t('cart.itemCount', { count: order.orderItems?.length || 0 })} •{' '}
                            <span className="font-semibold" style={{ color: settings.primaryColor }}>
                              {formatCurrency(order.totalAmount, currency)}
                            </span>
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>

                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="p-4 space-y-2">
                                {order.orderItems?.map(item => (
                                  <div key={item.id} className="flex justify-between items-start py-2 border-b border-slate-100 last:border-0">
                                    <div className="flex-1">
                                      <span className="font-medium text-slate-900 text-sm">
                                        {item.quantity}x {item.product?.name}
                                      </span>
                                      {item.modifiers && item.modifiers.length > 0 && (
                                        <div className="text-xs text-slate-500 mt-0.5">
                                          {item.modifiers.map(m => m.modifier?.displayName || '').filter(Boolean).join(', ')}
                                        </div>
                                      )}
                                    </div>
                                    <span className="text-sm text-slate-600">
                                      {formatCurrency(item.subtotal || 0, currency)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default OrdersContent;
