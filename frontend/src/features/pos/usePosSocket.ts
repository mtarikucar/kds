import { useOutboxStore } from '../../lib/offline/outbox';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { initializeSocket, disconnectSocket } from '../../lib/socket';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import { HardwareService, isTauri } from '../../lib/tauri';
import { BrowserPrint } from '../../lib/browserPrint';
import { useUiStore } from '../../store/uiStore';
import { useAuthStore } from '../../store/authStore';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { putOrder, refreshBills } from './orderCache';

/** Print a kitchen ticket on this device, if it is set up to print them. */
const printKitchenTicket = (snapshot: any) => {
  if (!snapshot) return;
  const onFail = (err: unknown) => {
    console.error('Kitchen ticket print failed:', err);
    // The snapshot is kept on the order, so the ticket can be printed again,
    // but the kitchen has to know that this one did not come out.
    toast.error(i18n.t('pos:kitchen.printFailed'));
  };
  const { browserPrintKitchen, browserPaperWidth, defaultKitchenPrinterId } = useUiStore.getState();
  if (isTauri()) {
    if (defaultKitchenPrinterId) {
      HardwareService.printKitchenOrder(defaultKitchenPrinterId, snapshot).catch(onFail);
    }
  } else if (browserPrintKitchen) {
    // Web till without the desktop app: print through the browser.
    BrowserPrint.printKitchenTicket(snapshot, browserPaperWidth).catch(onFail);
  }
};

export const usePosSocket = () => {
  const [isConnected, setIsConnected] = useState(false);
  const queryClient = useQueryClient();

  // Create notification sound using Web Audio API
  const playNotificationSound = () => {
    try {
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      oscillator.frequency.value = 880; // Higher pitch for POS notifications
      oscillator.type = 'sine';

      gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.4);

      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.4);
    } catch (error) {
      console.warn('Failed to play notification sound:', error);
    }
  };

  useEffect(() => {
    const socket = initializeSocket();

    const handleConnect = () => {
      console.log('POS socket connected');
      setIsConnected(true);
    };

    const handleDisconnect = () => {
      console.log('POS socket disconnected');
      setIsConnected(false);
    };

    const handleNewOrder = (event: any) => {
      console.log('[POS Socket] New order received:', event);

      // Pending-approval orders print only after a waiter approves them; the
      // approval sends order:new again. An order this terminal took offline
      // already had its ticket printed here.
      const printedOffline =
        typeof event.idempotencyKey === 'string' &&
        useOutboxStore.getState().printedOffline.includes(event.idempotencyKey);
      if (!event.requiresApproval && !printedOffline) {
        printKitchenTicket(event.kitchenTicketSnapshot);
      }

      // branchId is read at event time: the socket is re-roomed on a switch.
      putOrder(
        queryClient,
        event.requiresApproval ? { ...event, status: 'PENDING_APPROVAL' } : event,
        useBranchScopeStore.getState().branchId,
      );
      refreshBills(queryClient);

      // Play notification sound
      playNotificationSound();

      // Show toast notification for customer orders requiring approval
      if (event.requiresApproval) {
        toast.warning(i18n.t('pos:newCustomerOrder', { orderNumber: event.orderNumber }), {
          description: event.table ? `${i18n.t('pos:table')} ${event.table.number} - ${i18n.t('pos:pendingOrders.awaitingApproval')}` : i18n.t('pos:pendingOrders.awaitingApproval'),
          duration: 8000,
          position: 'top-right',
        });
      }
    };

    const handleOrderUpdated = (event: any) => {
      console.log('[POS Socket] Order updated:', event);

      putOrder(queryClient, event, useBranchScopeStore.getState().branchId);
      refreshBills(queryClient);
    };

    const handleOrderStatusChanged = (event: any) => {
      console.log('[POS Socket] Order status changed:', event);

      // Carries only the id and the status. The order's own updatedAt is left
      // alone: the event's clock is not the record's.
      const branchId = useBranchScopeStore.getState().branchId;
      const known = queryClient
        .getQueriesData<any>({ queryKey: ['orders'] })
        .flatMap(([, data]) => (Array.isArray(data) ? data : [data]))
        .find((o) => o?.id === event.orderId);
      if (known) {
        putOrder(
          queryClient,
          { id: event.orderId, status: event.status, tableId: known.tableId },
          branchId,
        );
      }
      refreshBills(queryClient);
    };

    const handleOrderItemStatusChanged = (event: any) => {
      console.log('[POS Socket] Order item status changed:', event);

      // Pure Socket.IO Push: Update order item status in all caches
      // Note: This event only contains orderItemId and status
      // We need to find and update the specific item within orders

      queryClient.setQueriesData(
        {
          predicate: (query) => {
            const queryKey = query.queryKey;
            return queryKey[0] === 'orders';
          },
        },
        (oldData: any) => {
          if (!Array.isArray(oldData)) return oldData;

          // Find the order containing this item and update it
          const updated = oldData.map((order: any) => {
            // Check both 'items' and 'orderItems' arrays for backwards compatibility
            const items = order.items || order.orderItems || [];
            const itemIndex = items.findIndex((item: any) => item.id === event.orderItemId);

            if (itemIndex >= 0) {
              const updatedItems = [...items];
              updatedItems[itemIndex] = {
                ...updatedItems[itemIndex],
                status: event.status,
              };

              console.log('[POS Socket] Updated order item status in cache:', event.orderItemId, event.status);

              return {
                ...order,
                items: order.items ? updatedItems : order.items,
                orderItems: order.orderItems ? updatedItems : order.orderItems,
              };
            }
            return order;
          });

          return updated;
        }
      );
    };

    const handleTableTransfer = (event: any) => {
      console.log('[POS Socket] Table orders transferred:', event);

      const branchId = useBranchScopeStore.getState().branchId;
      for (const order of event.orders ?? []) {
        putOrder(queryClient, { ...order, tableId: event.targetTableId }, branchId);
      }
      refreshBills(queryClient);

      // Play notification sound
      playNotificationSound();

      // Show toast notification
      toast.info(i18n.t('pos:transfer.socketNotification', {
        count: event.transferredCount,
        sourceTable: event.sourceTableNumber,
        targetTable: event.targetTableNumber,
      }), {
        duration: 5000,
        position: 'top-right',
      });
    };

    // ========================================
    // BILL REQUEST HANDLERS
    // ========================================

    const handleBillRequestNew = (event: any) => {
      console.log('[POS Socket] New bill request received:', event);

      // Add to bill requests cache. The panels read ['billRequests', branchId]
      // (useBillRequests); the previous ['billRequests','active'] key was a dead
      // write nobody read, so new requests never appeared live. branchId is read
      // fresh (socket re-roomed on switch) so the optimistic insert lands in the
      // active branch's list.
      const branchId = useBranchScopeStore.getState().branchId;
      const billRequests = queryClient.getQueryData<any[]>(['billRequests', branchId]) || [];
      queryClient.setQueryData(['billRequests', branchId], [event, ...billRequests]);
      console.log('[POS Socket] Added bill request to cache');

      // Invalidate tables to update bill request indicator
      queryClient.invalidateQueries({ queryKey: ['tables'] });

      // Play notification sound
      playNotificationSound();

      // Show toast notification
      // CARD = guest wants the card terminal brought to the table.
      const methodNote =
        event.paymentMethod === 'CARD'
          ? i18n.t('pos:billRequests.bringCardTerminal')
          : event.paymentMethod === 'CASH'
            ? i18n.t('pos:billRequests.payingCash')
            : undefined;
      const tableNote = event.table ? `${i18n.t('pos:table')} ${event.table.number}` : undefined;
      toast.warning(i18n.t('pos:notifications.newRequest', { type: i18n.t('pos:notifications.bill') }), {
        description: [tableNote, methodNote].filter(Boolean).join(' · ') || undefined,
        duration: 8000,
        position: 'top-right',
      });
    };

    const handleBillRequestUpdated = (event: any) => {
      console.log('[POS Socket] Bill request updated:', event);

      // Update or remove from bill requests cache based on status
      const branchId = useBranchScopeStore.getState().branchId;
      const billRequests = queryClient.getQueryData<any[]>(['billRequests', branchId]) || [];

      if (event.status === 'COMPLETED') {
        // Remove from active requests
        const updated = billRequests.filter(req => req.id !== event.id);
        queryClient.setQueryData(['billRequests', branchId], updated);
        console.log('[POS Socket] Removed completed bill request from cache');
      } else {
        // Update the request in cache
        const existingIndex = billRequests.findIndex(req => req.id === event.id);
        if (existingIndex >= 0) {
          const updated = [...billRequests];
          updated[existingIndex] = event;
          queryClient.setQueryData(['billRequests', branchId], updated);
          console.log('[POS Socket] Updated bill request in cache');
        }
      }

      // Invalidate tables to update bill request indicator
      queryClient.invalidateQueries({ queryKey: ['tables'] });
    };

    // ========================================
    // WAITER REQUEST HANDLERS
    // ========================================

    const handleWaiterRequestNew = (event: any) => {
      console.log('[POS Socket] New waiter request received:', event);

      // Add to waiter requests cache. Panels read ['waiterRequests', branchId]
      // (useWaiterRequests); the old ['waiterRequests','active'] write was dead.
      const branchId = useBranchScopeStore.getState().branchId;
      const waiterRequests = queryClient.getQueryData<any[]>(['waiterRequests', branchId]) || [];
      queryClient.setQueryData(['waiterRequests', branchId], [event, ...waiterRequests]);
      console.log('[POS Socket] Added waiter request to cache');

      // Invalidate tables to update waiter call indicator
      queryClient.invalidateQueries({ queryKey: ['tables'] });

      // Play notification sound
      playNotificationSound();

      // Show toast notification
      toast.warning(i18n.t('pos:notifications.newRequest', { type: i18n.t('pos:notifications.call') }), {
        description: event.table ? `${i18n.t('pos:table')} ${event.table.number}` : undefined,
        duration: 8000,
        position: 'top-right',
      });
    };

    const handleWaiterRequestUpdated = (event: any) => {
      console.log('[POS Socket] Waiter request updated:', event);

      // Update or remove from waiter requests cache based on status
      const branchId = useBranchScopeStore.getState().branchId;
      const waiterRequests = queryClient.getQueryData<any[]>(['waiterRequests', branchId]) || [];

      if (event.status === 'COMPLETED') {
        // Remove from active requests
        const updated = waiterRequests.filter(req => req.id !== event.id);
        queryClient.setQueryData(['waiterRequests', branchId], updated);
        console.log('[POS Socket] Removed completed waiter request from cache');
      } else {
        // Update the request in cache
        const existingIndex = waiterRequests.findIndex(req => req.id === event.id);
        if (existingIndex >= 0) {
          const updated = [...waiterRequests];
          updated[existingIndex] = event;
          queryClient.setQueryData(['waiterRequests', branchId], updated);
          console.log('[POS Socket] Updated waiter request in cache');
        }
      }

      // Invalidate tables to update waiter call indicator
      queryClient.invalidateQueries({ queryKey: ['tables'] });
    };

    // payment:success drives the auto-print + cash-drawer path for
    // payments that originate OUTSIDE the waiter UI — customer
    // self-pay (PayTR webhook → payByItems), refund flow, write-off,
    // and ALSO the waiter UI on a different tablet than the one that
    // initiated the payment.
    //
    // Skip the local print branch when this tablet's user is the one
    // who initiated the payment — their createPayment mutation's
    // onSuccess already fired a local print + cash drawer, so a
    // second print here would duplicate the fiş.
    const handlePaymentSuccess = (event: any) => {
      console.log('[POS Socket] Payment received:', event);
      // Cache invalidation always runs (every tablet wants fresh
      // order state, regardless of who initiated).
      queryClient.invalidateQueries({ queryKey: ['orders'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      queryClient.invalidateQueries({ queryKey: ['payableItems'] });
      queryClient.invalidateQueries({ queryKey: ['groupBillSummary'] });

      const myUserId = useAuthStore.getState().user?.id ?? null;
      const isMyOwnAction =
        event?.initiatedByUserId &&
        myUserId &&
        event.initiatedByUserId === myUserId;
      if (isMyOwnAction) return; // local mutation onSuccess already printed

      // Tauri-only: print the persisted receipt snapshot. Snapshot
      // travels in the event payload so the terminal doesn't need to
      // re-fetch anything. Failures are logged but not toasted —
      // this is a non-waiter event so the operator isn't watching.
      if (isTauri() && event?.receiptSnapshot) {
        const printerId = useUiStore.getState().defaultReceiptPrinterId;
        if (printerId) {
          HardwareService.printReceipt(printerId, event.receiptSnapshot).catch(
            (err) => console.error('Auto-print on payment:success failed:', err),
          );
          if (event.method === 'CASH') {
            HardwareService.openCashDrawer(printerId).catch((err) =>
              console.error('Cash drawer open failed:', err),
            );
          }
        }
      }
    };

    // Marş, and edits of a saved bill (added or cancelled lines). The event
    // carries a kitchen ticket with ONLY those lines.
    const handleItemsFired = (event: any) => {
      refreshBills(queryClient);
      printKitchenTicket(event?.kitchenTicketSnapshot);
    };

    // Hourly stock-alert pushes (StockAlertsService → KdsGateway). The POS
    // room is a subscriber the backend emit was missing — without a listener
    // the alert rendered nowhere. Mirror the request-toast pattern: a single
    // warning toast with the item/batch count, top-right (POS namespace key).
    const handleStockLowAlert = (event: any) => {
      console.log('[POS Socket] Low stock alert received:', event);
      // After a sale the names come along; the hourly check sends only rows.
      const names = (event?.items ?? []).filter((n: unknown) => typeof n === 'string');
      const text = names.length
        ? i18n.t('pos:notifications.lowStockNames', { names: names.join(', ') })
        : i18n.t('pos:notifications.lowStockAlert', { count: event?.count ?? 0 });
      toast.warning(text, {
        duration: 8000,
        position: 'top-right',
      });
    };

    const handleStockExpiryAlert = (event: any) => {
      console.log('[POS Socket] Stock expiry alert received:', event);
      toast.warning(i18n.t('pos:notifications.stockExpiryAlert', { count: event?.count ?? 0 }), {
        duration: 8000,
        position: 'top-right',
      });
    };

    // CRITICAL inventory-integrity alert (reversal failed on cancel).
    const handleStockReversalFailed = (event: any) => {
      console.log('[POS Socket] Stock reversal failed:', event);
      toast.error(
        i18n.t('pos:notifications.stockReversalFailed', {
          orderNumber: event?.orderNumber ?? '',
        }),
        { duration: 15000, position: 'top-right' },
      );
    };

    // Every table-status write rail emits floor:layout-updated — including
    // the reservation scheduler's auto-holds (AVAILABLE→RESERVED) and their
    // release on seat/cancel/no-show. Invalidate so the grid AND the live
    // floor map recolor without waiting for a poll (LiveFloorMap's own
    // socket hook only runs while the map view is mounted).
    const handleFloorLayoutUpdated = () => {
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      queryClient.invalidateQueries({ queryKey: ['floorPlan'] });
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('order:new', handleNewOrder);
    socket.on('order:updated', handleOrderUpdated);
    socket.on('order:status-changed', handleOrderStatusChanged);
    socket.on('order:item-status-changed', handleOrderItemStatusChanged);
    socket.on('order:items-fired', handleItemsFired);
    socket.on('table:orders-transferred', handleTableTransfer);
    socket.on('bill-request:new', handleBillRequestNew);
    socket.on('bill-request:updated', handleBillRequestUpdated);
    socket.on('waiter-request:new', handleWaiterRequestNew);
    socket.on('waiter-request:updated', handleWaiterRequestUpdated);
    socket.on('payment:success', handlePaymentSuccess);
    socket.on('stock:low-alert', handleStockLowAlert);
    socket.on('stock:expiry-alert', handleStockExpiryAlert);
    socket.on('stock:reversal-failed', handleStockReversalFailed);
    socket.on('floor:layout-updated', handleFloorLayoutUpdated);

    // Table merge/unmerge: invalidate tables cache
    const handleTableMergeOrUnmerge = () => {
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      queryClient.invalidateQueries({ queryKey: ['tableGroup'] });
    };
    socket.on('table:merged', handleTableMergeOrUnmerge);
    socket.on('table:unmerged', handleTableMergeOrUnmerge);

    // Room membership is decided server-side from the JWT role on connect;
    // no inbound join/leave messages are needed.

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('order:new', handleNewOrder);
      socket.off('order:updated', handleOrderUpdated);
      socket.off('order:status-changed', handleOrderStatusChanged);
      socket.off('order:item-status-changed', handleOrderItemStatusChanged);
      socket.off('order:items-fired', handleItemsFired);
      socket.off('payment:success', handlePaymentSuccess);
      socket.off('table:orders-transferred', handleTableTransfer);
      socket.off('bill-request:new', handleBillRequestNew);
      socket.off('bill-request:updated', handleBillRequestUpdated);
      socket.off('waiter-request:new', handleWaiterRequestNew);
      socket.off('waiter-request:updated', handleWaiterRequestUpdated);
      socket.off('table:merged', handleTableMergeOrUnmerge);
      socket.off('table:unmerged', handleTableMergeOrUnmerge);
      socket.off('stock:low-alert', handleStockLowAlert);
      socket.off('stock:expiry-alert', handleStockExpiryAlert);
      socket.off('stock:reversal-failed', handleStockReversalFailed);
      socket.off('floor:layout-updated', handleFloorLayoutUpdated);
      disconnectSocket();
    };
  }, [queryClient]);

  return { isConnected };
};
