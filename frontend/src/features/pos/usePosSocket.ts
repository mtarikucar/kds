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

      // Auto-print kitchen ticket on the desktop POS terminal. Gated on
      // isTauri() and a configured default kitchen printer; web users
      // see no prints. Failures are logged but never surface to the
      // operator — the snapshot is persisted on the backend so the
      // ticket can be reprinted from the order detail view.
      // Skip pending-approval orders: those go to kitchen only after a
      // waiter approves, at which point they're emitted as a status
      // change rather than order:new.
      // An order this terminal took offline already had its kitchen ticket
      // printed locally; its replay must not print it a second time.
      const printedOffline =
        typeof event.idempotencyKey === 'string' &&
        useOutboxStore.getState().printedOffline.includes(event.idempotencyKey);
      // Web till without the desktop app: print through the browser when
      // this device has kitchen printing switched on.
      if (
        !isTauri() &&
        !event.requiresApproval &&
        !printedOffline &&
        event.kitchenTicketSnapshot &&
        useUiStore.getState().browserPrintKitchen
      ) {
        BrowserPrint.printKitchenTicket(
          event.kitchenTicketSnapshot,
          useUiStore.getState().browserPaperWidth,
        ).catch((err) => console.error('Browser kitchen print failed:', err));
      }
      if (isTauri() && !event.requiresApproval && !printedOffline) {
        const kitchenPrinterId = useUiStore.getState().defaultKitchenPrinterId;
        if (kitchenPrinterId && event.kitchenTicketSnapshot) {
          HardwareService.printKitchenOrder(
            kitchenPrinterId,
            event.kitchenTicketSnapshot,
          ).catch((err) => {
            console.error('Kitchen ticket print failed:', err);
            // Non-blocking: the snapshot is persisted on the order so the
            // ticket can be reprinted, but the kitchen needs to know the
            // auto-print silently failed (previously this was console-only).
            toast.error(
              i18n.t(
                'pos.kitchen.printFailed',
                'Kitchen ticket print failed — reprint from the order.',
              ),
            );
          });
        }
      }

      // Pure Socket.IO Push: Directly inject order into React Query cache
      // No API calls, instant UI updates.
      // branchId is read fresh at event time (the socket is re-roomed to the
      // active branch on switch) and appended to every order cache key so the
      // optimistic write lands in the same branch-scoped entry the POS/KDS
      // read hooks register (queryKey convention: branchId is last).
      const branchId = useBranchScopeStore.getState().branchId;

      // 1. Add to pending approval cache if requiresApproval
      if (event.requiresApproval) {
        const pendingOrders = queryClient.getQueryData<any[]>(['orders', 'pending', branchId]) || [];
        queryClient.setQueryData(['orders', 'pending', branchId], [event, ...pendingOrders]);
        console.log('[POS Socket] Added order to pending approval cache');
      }

      // 2. Add to table-specific cache if table present
      if (event.tableId) {
        // Match POS page query key format with status filter
        const activeStatuses = 'PENDING,PREPARING,READY,SERVED';
        const tableQueryKey = ['orders', { tableId: event.tableId, status: activeStatuses }, branchId];
        const tableOrders = queryClient.getQueryData<any[]>(tableQueryKey) || [];

        // Only add if not PENDING_APPROVAL (those stay in separate panel)
        if (event.status !== 'PENDING_APPROVAL') {
          queryClient.setQueryData(tableQueryKey, [event, ...tableOrders]);
          console.log('[POS Socket] Added order to table cache:', event.tableId);
        }
      }

      // 3. Invalidate tables to update occupied status (lightweight operation)
      queryClient.invalidateQueries({ queryKey: ['tables'] });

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

      // Pure Socket.IO Push: Update order in all relevant caches.
      // branchId (read fresh) is appended to every order cache key so writes
      // hit the same branch-scoped entries the read hooks register.
      const branchId = useBranchScopeStore.getState().branchId;

      // 1. If order was approved (transitioned from PENDING_APPROVAL to PENDING)
      // Remove from pending approval cache and add to table cache
      if (event.status !== 'PENDING_APPROVAL') {
        // Remove from pending approval cache
        const pendingOrders = queryClient.getQueryData<any[]>(['orders', 'pending', branchId]) || [];
        const updatedPending = pendingOrders.filter(order => order.id !== event.id);
        queryClient.setQueryData(['orders', 'pending', branchId], updatedPending);
        console.log('[POS Socket] Removed order from pending approval cache');

        // Add/update in table-specific cache
        if (event.tableId) {
          // Match POS page query key format with status filter
          const activeStatuses = 'PENDING,PREPARING,READY,SERVED';
          const tableQueryKey = ['orders', { tableId: event.tableId, status: activeStatuses }, branchId];
          const tableOrders = queryClient.getQueryData<any[]>(tableQueryKey) || [];

          const existingIndex = tableOrders.findIndex(order => order.id === event.id);
          if (existingIndex >= 0) {
            // Update existing order
            const updated = [...tableOrders];
            updated[existingIndex] = event;
            queryClient.setQueryData(tableQueryKey, updated);
            console.log('[POS Socket] Updated existing order in table cache');
          } else {
            // Add new order (e.g., approved order)
            queryClient.setQueryData(tableQueryKey, [event, ...tableOrders]);
            console.log('[POS Socket] Added order to table cache after approval');
          }
        }
      } else {
        // Still pending approval, just update in pending cache
        const pendingOrders = queryClient.getQueryData<any[]>(['orders', 'pending', branchId]) || [];
        const existingIndex = pendingOrders.findIndex(order => order.id === event.id);
        if (existingIndex >= 0) {
          const updated = [...pendingOrders];
          updated[existingIndex] = event;
          queryClient.setQueryData(['orders', 'pending', branchId], updated);
          console.log('[POS Socket] Updated order in pending approval cache');
        }
      }

      // 2. Update in any other caches via predicate (for KDS, etc.)
      queryClient.setQueriesData(
        {
          predicate: (query) => {
            const queryKey = query.queryKey;
            // Update all order list queries (except pending which we handled above)
            return queryKey[0] === 'orders' && queryKey[1] !== 'pending';
          },
        },
        (oldData: any) => {
          if (!Array.isArray(oldData)) return oldData;
          const existingIndex = oldData.findIndex((order: any) => order.id === event.id);
          if (existingIndex >= 0) {
            // Update existing order
            const updated = [...oldData];
            updated[existingIndex] = event;
            return updated;
          } else if (event.status === 'PENDING') {
            // Add newly approved order (transitioned from PENDING_APPROVAL to PENDING)
            return [event, ...oldData];
          }
          return oldData;
        }
      );

      // 3. Invalidate tables to update status (lightweight operation)
      queryClient.invalidateQueries({ queryKey: ['tables'] });

      // 4. Invalidate payable-items so the progressive payment modal
      //    reflects another waiter's per-item payment in real time.
      queryClient.invalidateQueries({ queryKey: ['payableItems'] });
    };

    const handleOrderStatusChanged = (event: any) => {
      console.log('[POS Socket] Order status changed:', event);

      // Pure Socket.IO Push: Update order status in all caches
      // Note: This event only contains orderId and status, not full order
      // So we update the status field in existing cache entries

      queryClient.setQueriesData(
        {
          predicate: (query) => {
            const queryKey = query.queryKey;
            return queryKey[0] === 'orders';
          },
        },
        (oldData: any) => {
          if (!Array.isArray(oldData)) return oldData;
          const existingIndex = oldData.findIndex((order: any) => order.id === event.orderId);
          if (existingIndex >= 0) {
            const updated = [...oldData];
            updated[existingIndex] = {
              ...updated[existingIndex],
              status: event.status,
              updatedAt: event.timestamp || new Date().toISOString(),
            };
            console.log('[POS Socket] Updated order status in cache:', event.orderId, event.status);
            return updated;
          }
          return oldData;
        }
      );

      // Invalidate tables to update status (lightweight operation)
      queryClient.invalidateQueries({ queryKey: ['tables'] });
      // Same reason as in handleOrderUpdated — keep progressive-payment
      // modal in sync across waiters.
      queryClient.invalidateQueries({ queryKey: ['payableItems'] });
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
                updatedAt: event.timestamp || new Date().toISOString(),
              };

              console.log('[POS Socket] Updated order item status in cache:', event.orderItemId, event.status);

              return {
                ...order,
                items: order.items ? updatedItems : order.items,
                orderItems: order.orderItems ? updatedItems : order.orderItems,
                updatedAt: event.timestamp || new Date().toISOString(),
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

      const { sourceTableId, targetTableId, orders } = event;
      const branchId = useBranchScopeStore.getState().branchId;

      // Remove orders from source table cache
      const sourceActiveStatuses = 'PENDING,PREPARING,READY,SERVED';
      const sourceQueryKey = ['orders', { tableId: sourceTableId, status: sourceActiveStatuses }, branchId];
      queryClient.setQueryData(sourceQueryKey, []);
      console.log('[POS Socket] Cleared source table cache:', sourceTableId);

      // Add orders to target table cache
      const targetQueryKey = ['orders', { tableId: targetTableId, status: sourceActiveStatuses }, branchId];
      const existingTargetOrders = queryClient.getQueryData<any[]>(targetQueryKey) || [];
      queryClient.setQueryData(targetQueryKey, [...orders, ...existingTargetOrders]);
      console.log('[POS Socket] Updated target table cache with', orders.length, 'orders');

      // Invalidate tables to update status (source → AVAILABLE, target → OCCUPIED)
      queryClient.invalidateQueries({ queryKey: ['tables'] });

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

    // Marş: held course(s) were fired from a POS/waiter tablet. The event
    // carries a kitchen ticket with ONLY the fired lines, so the desktop
    // POS prints just those (the first ticket at order:new left them off).
    const handleItemsFired = (event: any) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      if (isTauri() && event?.kitchenTicketSnapshot) {
        const kitchenPrinterId = useUiStore.getState().defaultKitchenPrinterId;
        if (kitchenPrinterId) {
          HardwareService.printKitchenOrder(
            kitchenPrinterId,
            event.kitchenTicketSnapshot,
          ).catch((err) => {
            console.error('Fired-course kitchen ticket print failed:', err);
            toast.error(
              i18n.t(
                'pos.kitchen.printFailed',
                'Kitchen ticket print failed — reprint from the order.',
              ),
            );
          });
        }
      }
    };

    // Hourly stock-alert pushes (StockAlertsService → KdsGateway). The POS
    // room is a subscriber the backend emit was missing — without a listener
    // the alert rendered nowhere. Mirror the request-toast pattern: a single
    // warning toast with the item/batch count, top-right (POS namespace key).
    const handleStockLowAlert = (event: any) => {
      console.log('[POS Socket] Low stock alert received:', event);
      toast.warning(i18n.t('pos:notifications.lowStockAlert', { count: event?.count ?? 0 }), {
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
