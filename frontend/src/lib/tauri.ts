// Tauri API wrapper
// This file provides a clean interface to Tauri desktop features
// Falls back gracefully when running in browser mode

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import type {
  DeviceConfig,
  DeviceStatus,
  HardwareConfig,
  HardwareEvent,
  ReceiptData as NewReceiptData,
  ReceiptSnapshot,
  KitchenOrderData,
  KitchenTicketSnapshot,
  TextAlignment,
  TextStyle,
  BarcodeType,
} from '../types/hardware';

// Check if running in Tauri
export const isTauri = (): boolean => {
  return typeof window !== 'undefined' && '__TAURI__' in window;
};

// Hardware Service - New unified hardware management API
export class HardwareService {
  /**
   * Initialize hardware manager with backend URL
   */
  static async initialize(backendUrl: string, authToken?: string | null): Promise<string> {
    if (!isTauri()) {
      console.warn('Hardware service only available in desktop mode');
      return 'Hardware service not available in web mode';
    }

    try {
      // The hardware endpoints need the signed-in user's token.
      return await invoke<string>('initialize_hardware', {
        backendUrl,
        authToken: authToken ?? null,
      });
    } catch (error) {
      console.error('Failed to initialize hardware:', error);
      throw error;
    }
  }

  /**
   * List all configured hardware devices
   */
  static async listDevices(): Promise<DeviceStatus[]> {
    if (!isTauri()) {
      return [];
    }

    try {
      return await invoke<DeviceStatus[]>('list_devices');
    } catch (error) {
      console.error('Failed to list devices:', error);
      throw error;
    }
  }

  /**
   * Persist a new device row in `~/.kds/hardware.json` (or update an
   * existing one with the same `id`). Per-machine config — each POS
   * terminal has its own paired hardware. The frontend
   * IntegrationsSettingsPage save flow calls this AFTER a successful
   * backend integration write, so the tenant-level metadata and the
   * per-terminal pairing stay in sync.
   *
   * The `device` shape is the JSON the Rust side deserializes into
   * `hardware::config::DeviceConfig`. Matching field names + tagged
   * connection union are documented in `frontend/src/types/hardware.ts`.
   */
  static async addDevice(device: {
    id: string;
    name: string;
    device_type: string;
    enabled: boolean;
    auto_connect: boolean;
    connection: { connection_type: string; config: Record<string, any> };
    settings?: Record<string, any>;
  }): Promise<unknown> {
    if (!isTauri()) {
      console.warn('addDevice only available in desktop mode');
      return null;
    }

    try {
      return await invoke('add_device', { device });
    } catch (error) {
      console.error('Failed to add device:', error);
      throw error;
    }
  }

  /**
   * Drop a device row from `~/.kds/hardware.json`. Disconnect first if
   * still connected; the caller can `disconnectDevice` separately to
   * be explicit (we do that in IntegrationsSettingsPage's delete flow).
   */
  static async removeDevice(deviceId: string): Promise<string> {
    if (!isTauri()) {
      throw new Error('Hardware service only available in desktop mode');
    }

    try {
      return await invoke<string>('remove_device', { deviceId });
    } catch (error) {
      console.error('Failed to remove device:', error);
      throw error;
    }
  }

  /**
   * Connect to a specific device
   */
  static async connectDevice(deviceId: string): Promise<string> {
    if (!isTauri()) {
      throw new Error('Hardware service only available in desktop mode');
    }

    try {
      // The shipped Tauri app registers `reconnect_device` (disconnect+connect),
      // not a bare `connect_device` — invoking the latter made every Connect
      // action reject before reaching a handler. reconnect_device connects a
      // registered-but-disconnected device, which is exactly this action.
      return await invoke<string>('reconnect_device', { deviceId });
    } catch (error) {
      console.error('Failed to connect device:', error);
      throw error;
    }
  }

  /**
   * Disconnect from a specific device
   */
  static async disconnectDevice(deviceId: string): Promise<string> {
    if (!isTauri()) {
      throw new Error('Hardware service only available in desktop mode');
    }

    try {
      return await invoke<string>('disconnect_device', { deviceId });
    } catch (error) {
      console.error('Failed to disconnect device:', error);
      throw error;
    }
  }

  /**
   * Test a device to verify it's working
   */
  static async testDevice(deviceId: string): Promise<string> {
    if (!isTauri()) {
      throw new Error('Hardware service only available in desktop mode');
    }

    try {
      return await invoke<string>('test_device', { deviceId });
    } catch (error) {
      console.error('Failed to test device:', error);
      throw error;
    }
  }

  /**
   * Print a receipt by passing the backend-persisted snapshot directly.
   * The Rust side accepts the same versioned shape (ReceiptSnapshot) so
   * no client-side translation is needed — the JSON from
   * Payment.receiptSnapshot ships through unchanged.
   */
  static async printReceipt(
    deviceId: string,
    receipt: ReceiptSnapshot
  ): Promise<string> {
    if (!isTauri()) {
      console.warn('Hardware printing only available in desktop mode');
      window.print();
      return 'Printed using browser';
    }

    try {
      return await invoke<string>('print_receipt', { deviceId, receipt });
    } catch (error) {
      console.error('Failed to print receipt:', error);
      throw error;
    }
  }

  /**
   * Print a kitchen ticket from the backend-persisted snapshot.
   * Same pass-through pattern as printReceipt — Rust accepts
   * KitchenTicketSnapshot directly from Order.kitchenTicketSnapshot.
   */
  static async printKitchenOrder(
    deviceId: string,
    ticket: KitchenTicketSnapshot
  ): Promise<string> {
    if (!isTauri()) {
      throw new Error('Hardware printing only available in desktop mode');
    }

    try {
      return await invoke<string>('print_kitchen_order', { deviceId, ticket });
    } catch (error) {
      console.error('Failed to print kitchen order:', error);
      throw error;
    }
  }

  /**
   * Open the cash drawer wired to the configured printer.
   *
   * Invokes the registered Tauri command `open_cash_drawer_via_printer`
   * (main.rs invoke_handler) — this is the ONLY registered drawer command;
   * there is no bare `open_cash_drawer` command. Tauri auto-maps the
   * snake_case `device_id` param from `{ deviceId }`.
   */
  static async openCashDrawer(deviceId: string): Promise<string> {
    if (!isTauri()) {
      throw new Error('Hardware control only available in desktop mode');
    }

    try {
      return await invoke<string>('open_cash_drawer_via_printer', { deviceId });
    } catch (error) {
      console.error('Failed to open cash drawer:', error);
      throw error;
    }
  }

  /**
   * Listen for hardware events
   */
  static async listenToHardwareEvents(
    callback: (event: HardwareEvent) => void
  ): Promise<() => void> {
    if (!isTauri()) {
      return () => {}; // No-op unsubscribe
    }

    try {
      const unlisten = await listen<HardwareEvent>('hardware-event', (event) => {
        callback(event.payload);
      });
      return unlisten;
    } catch (error) {
      console.error('Failed to listen to hardware events:', error);
      return () => {};
    }
  }
}

// Printer types
// @deprecated - Use HardwareService instead
/**
 * Çağrı-ID box on a COM port of this computer (desktop app only). The Rust
 * side emits a `caller-id` event per call; see useDesktopHardware.
 */
export class CallerIdService {
  static async listSerialPorts(): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke<string[]>('list_serial_ports');
  }

  static async start(port: string, baudRate?: number): Promise<string> {
    return invoke<string>('start_caller_id', { port, baudRate: baudRate ?? null });
  }

  static async stop(): Promise<void> {
    if (!isTauri()) return;
    await invoke('stop_caller_id');
  }

  static async onCall(
    callback: (call: { phone: string; raw: string; port: string }) => void,
  ): Promise<() => void> {
    if (!isTauri()) return () => {};
    return listen<{ phone: string; raw: string; port: string }>('caller-id', (e) =>
      callback(e.payload),
    );
  }
}

export interface PrinterInfo {
  name: string;
  port: string;
  status: string;
}

export interface ReceiptData {
  order_id: string;
  items: Array<{
    name: string;
    quantity: number;
    price: number;
  }>;
  total: number;
  payment_method: string;
  table_number?: string;
}

// Printer Service
export class PrinterService {
  /**
   * List all available printers
   */
  static async listPrinters(): Promise<PrinterInfo[]> {
    if (!isTauri()) {
      console.warn('Printer service only available in desktop mode');
      return [];
    }

    try {
      return await invoke<PrinterInfo[]>('list_printers');
    } catch (error) {
      console.error('Failed to list printers:', error);
      throw error;
    }
  }

  /**
   * Set the default printer
   */
  static async setPrinter(port: string): Promise<string> {
    if (!isTauri()) {
      throw new Error('Printer service only available in desktop mode');
    }

    try {
      return await invoke<string>('set_printer', { port });
    } catch (error) {
      console.error('Failed to set printer:', error);
      throw error;
    }
  }

  /**
   * Get current configured printer
   */
  static async getPrinter(): Promise<string | null> {
    if (!isTauri()) {
      return null;
    }

    try {
      return await invoke<string | null>('get_printer');
    } catch (error) {
      console.error('Failed to get printer:', error);
      return null;
    }
  }

  /**
   * Print a customer receipt
   */
  static async printReceipt(receipt: ReceiptData): Promise<string> {
    if (!isTauri()) {
      // Fallback to browser print
      console.log('Falling back to browser print');
      window.print();
      return 'Printed using browser';
    }

    try {
      return await invoke<string>('print_receipt', { receipt });
    } catch (error) {
      console.error('Failed to print receipt:', error);
      throw error;
    }
  }

  /**
   * Print a kitchen order ticket
   */
  static async printKitchenOrder(receipt: ReceiptData): Promise<string> {
    if (!isTauri()) {
      console.warn('Kitchen printer only available in desktop mode');
      return 'Kitchen printer not available in web mode';
    }

    try {
      return await invoke<string>('print_kitchen_order', { receipt });
    } catch (error) {
      console.error('Failed to print kitchen order:', error);
      throw error;
    }
  }

  /**
   * Open cash drawer
   */
  static async openCashDrawer(): Promise<string> {
    if (!isTauri()) {
      throw new Error('Cash drawer only available in desktop mode');
    }

    try {
      return await invoke<string>('open_cash_drawer');
    } catch (error) {
      console.error('Failed to open cash drawer:', error);
      throw error;
    }
  }
}

// Window Management
export class WindowService {
  /**
   * Minimize window
   */
  static async minimize(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().minimize();
  }

  /**
   * Maximize window
   */
  static async maximize(): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().toggleMaximize();
  }

  /**
   * Close window
   */
  static async close(): Promise<void> {
    if (!isTauri()) {
      window.close();
      return;
    }
    await getCurrentWindow().close();
  }

  /**
   * Set window to fullscreen
   */
  static async setFullscreen(fullscreen: boolean): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().setFullscreen(fullscreen);
  }

  /**
   * Check if window is maximized
   */
  static async isMaximized(): Promise<boolean> {
    if (!isTauri()) return false;
    return await getCurrentWindow().isMaximized();
  }

  /**
   * Set window always on top
   */
  static async setAlwaysOnTop(alwaysOnTop: boolean): Promise<void> {
    if (!isTauri()) return;
    await getCurrentWindow().setAlwaysOnTop(alwaysOnTop);
  }
}

// Notification Service
export class NotificationService {
  /**
   * Send a desktop notification
   */
  static async send(title: string, body: string): Promise<void> {
    // Use browser notifications for both web and Tauri
    if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        new Notification(title, { body });
      } else if (Notification.permission !== 'denied') {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          new Notification(title, { body });
        }
      }
    }
  }

  /**
   * Request notification permission
   */
  static async requestPermission(): Promise<boolean> {
    if ('Notification' in window) {
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    }
    return false;
  }
}

// Keyboard Shortcuts
export const setupKeyboardShortcuts = () => {
  if (!isTauri()) return;

  // F11 - Toggle fullscreen
  document.addEventListener('keydown', async (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      const isMax = await WindowService.isMaximized();
      await WindowService.setFullscreen(!isMax);
    }
  });
};

export default {
  isTauri,
  HardwareService,
  PrinterService, // Deprecated
  WindowService,
  NotificationService,
  setupKeyboardShortcuts,
};
