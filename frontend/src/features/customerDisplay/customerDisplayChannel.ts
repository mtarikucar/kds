/**
 * Customer-facing display (second screen) protocol.
 *
 * The POS and the customer display run in the same browser profile / desktop
 * app on one computer with two monitors (or a dual-screen POS terminal). They
 * talk over a BroadcastChannel, so nothing goes through the server and the
 * display needs no login of its own. The POS sends ready-formatted strings:
 * the display never does money math or currency formatting.
 */

export const CUSTOMER_DISPLAY_CHANNEL = 'hummytummy-customer-display';

export interface CustomerDisplayLine {
  key: string;
  name: string;
  quantity: number;
  /** Modifier / combo picks, already joined for display. */
  detail?: string;
  lineTotal: string;
}

export type CustomerDisplayMessage =
  | {
      type: 'cart';
      lines: CustomerDisplayLine[];
      subtotal: string;
      discount?: string;
      /** Kuver (cover charge), when the table has one. */
      cover?: string;
      /** Service charge, when the business adds one. */
      service?: string;
      total: string;
    }
  | { type: 'due'; total: string }
  | { type: 'paid'; total: string }
  | { type: 'idle' }
  /** Sent by a display when it opens, so the POS re-sends its state. */
  | { type: 'hello' }
  /** Restaurant name shown on the idle screen. */
  | { type: 'brand'; name: string };

export interface CustomerDisplayPort {
  post: (msg: CustomerDisplayMessage) => void;
  subscribe: (fn: (msg: CustomerDisplayMessage) => void) => () => void;
  close: () => void;
}

/** Null-safe channel: a no-op where BroadcastChannel is missing (old WebViews, tests). */
export function openCustomerDisplayChannel(): CustomerDisplayPort {
  if (typeof BroadcastChannel === 'undefined') {
    return { post: () => {}, subscribe: () => () => {}, close: () => {} };
  }
  const ch = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
  return {
    post: (msg) => {
      try {
        ch.postMessage(msg);
      } catch {
        // A closed channel must never break the till.
      }
    },
    subscribe: (fn) => {
      const handler = (e: MessageEvent) => {
        if (e.data && typeof e.data.type === 'string') fn(e.data as CustomerDisplayMessage);
      };
      ch.addEventListener('message', handler);
      return () => ch.removeEventListener('message', handler);
    },
    close: () => ch.close(),
  };
}

export const CUSTOMER_DISPLAY_PATH = '/customer-display';

/**
 * Open the display window. In the desktop app it becomes its own window,
 * full-screen on the second monitor when there is one; in a browser it is a
 * popup the cashier drags to the customer-facing screen.
 */
export async function openCustomerDisplayWindow(
  isTauri: boolean,
  /** Router-aware URL (useHref), so a /app basename is kept. */
  href: string = CUSTOMER_DISPLAY_PATH,
): Promise<void> {
  if (isTauri) {
    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const existing = await WebviewWindow.getByLabel('customer-display');
      if (existing) {
        await existing.setFocus();
        return;
      }
      const { availableMonitors, primaryMonitor } = await import('@tauri-apps/api/window');
      const monitors = await availableMonitors();
      const primary = await primaryMonitor();
      const second = monitors.find(
        (m) => !primary || m.position.x !== primary.position.x || m.position.y !== primary.position.y,
      );
      const scale = second?.scaleFactor ?? 1;
      new WebviewWindow('customer-display', {
        url: href,
        title: 'HummyTummy',
        x: second ? second.position.x / scale : undefined,
        y: second ? second.position.y / scale : undefined,
        width: 1024,
        height: 768,
        fullscreen: !!second,
        decorations: !second,
      });
      return;
    } catch {
      // Fall through to a plain popup.
    }
  }
  window.open(href, 'hummytummy-customer-display', 'width=1024,height=768');
}
