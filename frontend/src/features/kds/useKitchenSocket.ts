import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { initializeSocket, disconnectSocket } from '../../lib/socket';
import { OrderStatusChangedEvent } from '../../types';
import { toast } from 'sonner';
import i18n from '../../i18n/config';

// Single shared AudioContext — Chromium limits concurrent contexts per tab
// and throws on construction in suspended states after ~6. Reused across
// every notification click instead of allocating fresh on each order.
let sharedAudioContext: AudioContext | null = null;
const getAudioContext = (): AudioContext | null => {
  if (sharedAudioContext) return sharedAudioContext;
  try {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return null;
    sharedAudioContext = new Ctor();
    return sharedAudioContext;
  } catch {
    return null;
  }
};

export const useKitchenSocket = () => {
  const [isConnected, setIsConnected] = useState(false);
  const queryClient = useQueryClient();

  const playNotificationSound = () => {
    try {
      const audioContext = getAudioContext();
      if (!audioContext) return;
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      oscillator.frequency.value = 800;
      oscillator.type = 'sine';
      gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.5);
      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.5);
    } catch (error) {
      console.warn('Failed to play notification sound:', error);
    }
  };

  useEffect(() => {
    const socket = initializeSocket();

    const handleConnect = () => {
      console.log('Kitchen socket connected');
      setIsConnected(true);
      // deep-review FH4: socket.io does NOT replay events emitted while the
      // socket was disconnected, so any order:new/updated/status-changed that
      // fired during a drop is permanently lost and the board goes stale.
      // Refetch the orders truth on every (re)connect so the kitchen board
      // reconciles after a reconnect (and on first connect, harmless).
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    };

    const handleDisconnect = () => {
      console.log('Kitchen socket disconnected');
      setIsConnected(false);
    };

    const handleNewOrder = (event: any) => {
      console.log('[KDS Socket] New order received:', event);
      queryClient.invalidateQueries({ queryKey: ['orders'] });

      // Play notification sound
      playNotificationSound();

      // Show toast notification
      toast.success(i18n.t('kitchen:kitchen.newOrderNotification', { orderNumber: event.orderNumber }), {
        duration: 5000,
        position: 'top-center',
      });
    };

    const handleOrderUpdated = (event: any) => {
      console.log('Order updated:', event);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['orders', event.orderId] });

      // Play notification sound for updated orders too
      playNotificationSound();

      // Show toast notification
      toast.info(i18n.t('kitchen:kitchen.orderUpdatedNotification', { orderNumber: event.orderNumber }), {
        duration: 5000,
        position: 'top-center',
      });
    };

    const handleOrderStatusChanged = (event: OrderStatusChangedEvent) => {
      console.log('Order status changed:', event);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['orders', event.orderId] });
    };

    // Marş: the waiter fired a held course — those lines go live now.
    const handleItemsFired = (event: { orderNumber?: string; course?: number | null }) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      playNotificationSound();
      toast.success(
        i18n.t('kitchen:kitchen.courseFiredNotification', {
          orderNumber: event?.orderNumber ?? '',
          defaultValue: 'Course fired: {{orderNumber}}',
        }),
        { duration: 6000, position: 'top-center' },
      );
    };

    // Hourly stock-alert pushes (StockAlertsService → KdsGateway). These are
    // the kitchen-room subscribers the backend emit was missing — without a
    // listener the alert rendered nowhere. Mirror the order-toast pattern:
    // a single warning toast with the item/batch count, top-center.
    const handleStockLowAlert = (event: { count: number; items?: unknown[] }) => {
      console.log('[KDS Socket] Low stock alert received:', event);
      // After a sale the names come along; the hourly check sends only rows.
      const names = (event?.items ?? []).filter((n: unknown) => typeof n === 'string');
      const text = names.length
        ? i18n.t('kitchen:kitchen.lowStockNames', { names: names.join(', ') })
        : i18n.t('kitchen:kitchen.lowStockAlert', { count: event?.count ?? 0 });
      toast.warning(text, {
        duration: 8000,
        position: 'top-center',
      });
    };

    const handleStockExpiryAlert = (event: { count: number }) => {
      console.log('[KDS Socket] Stock expiry alert received:', event);
      toast.warning(i18n.t('kitchen:kitchen.stockExpiryAlert', { count: event?.count ?? 0 }), {
        duration: 8000,
        position: 'top-center',
      });
    };

    // M8 — a table transfer (POS "move order to another table") re-routes the
    // order's tableId in the DB and emits table:orders-transferred to the
    // kitchen room, but the board never listened, so the moved order kept
    // rendering under the OLD table indefinitely (food delivered to the wrong
    // table). Invalidate the orders list so the board re-fetches and the card
    // moves to the new table. A prefix invalidate on ['orders'] is correct
    // because the KDS query key is ['orders', filters, branchId]; POS's
    // per-table setQueryData approach does not apply to this flat list.
    const handleTableTransfer = (event: any) => {
      console.log('[KDS Socket] Table orders transferred:', event);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    };

    // CRITICAL: stock reversal failed on a cancelled order — counts are now
    // wrong until reconciled. Error toast (not a routine warning).
    const handleStockReversalFailed = (event: { orderNumber?: string }) => {
      console.log('[KDS Socket] Stock reversal failed:', event);
      toast.error(
        i18n.t('kitchen:kitchen.stockReversalFailed', {
          orderNumber: event?.orderNumber ?? '',
        }),
        { duration: 15000, position: 'top-center' },
      );
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('order:new', handleNewOrder);
    socket.on('order:updated', handleOrderUpdated);
    socket.on('order:status-changed', handleOrderStatusChanged);
    socket.on('order:items-fired', handleItemsFired);
    socket.on('table:orders-transferred', handleTableTransfer);
    socket.on('stock:low-alert', handleStockLowAlert);
    socket.on('stock:expiry-alert', handleStockExpiryAlert);
    socket.on('stock:reversal-failed', handleStockReversalFailed);

    // Room membership is decided server-side from the JWT role on connect;
    // no inbound join/leave messages are needed.

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('order:new', handleNewOrder);
      socket.off('order:updated', handleOrderUpdated);
      socket.off('order:status-changed', handleOrderStatusChanged);
      socket.off('order:items-fired', handleItemsFired);
      socket.off('table:orders-transferred', handleTableTransfer);
      socket.off('stock:low-alert', handleStockLowAlert);
      socket.off('stock:expiry-alert', handleStockExpiryAlert);
      socket.off('stock:reversal-failed', handleStockReversalFailed);
      disconnectSocket();
    };
  }, [queryClient]);

  return { isConnected };
};
