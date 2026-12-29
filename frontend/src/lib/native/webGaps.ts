/**
 * What browsers only give to pages with an https address. The iPhone app's
 * pages have an address of their own (capacitor://), so WebKit may leave these
 * out, and without `randomUUID` not a single order can be sent. Runs before
 * anything else in main.tsx; where the browser has them, nothing is touched.
 */
export function fillWebGaps(): void {
  if (typeof crypto !== 'undefined' && !crypto.randomUUID) {
    Object.defineProperty(crypto, 'randomUUID', {
      configurable: true,
      value: () => {
        const b = crypto.getRandomValues(new Uint8Array(16));
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        const hex = Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
        return [
          hex.slice(0, 8),
          hex.slice(8, 12),
          hex.slice(12, 16),
          hex.slice(16, 20),
          hex.slice(20),
        ].join('-');
      },
    });
  }
  if (typeof navigator !== 'undefined' && !navigator.clipboard) {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: copyByHand },
    });
  }
}

async function copyByHand(text: string): Promise<void> {
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.appendChild(box);
  box.select();
  const ok = document.execCommand('copy');
  box.remove();
  if (!ok) throw new Error('copy failed');
}

/**
 * What phones and tablets with an older browser inside do not have yet. Android
 * keeps that browser apart from the system, and it can be years old. Our build
 * turns new syntax into old, but leaves new functions alone: without these the
 * page that needs one shows an error instead. apps/mobile/scripts/build-web.mjs
 * stops the build when the code starts to use another one.
 */
export function fillOldBrowserGaps(): void {
  add(Object, 'hasOwn', (object: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(object, key),
  );
  const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as object;
  for (const list of [Array.prototype, String.prototype, typedArray]) add(list, 'at', at);
  add(globalThis, 'structuredClone', <T>(value: T): T => copyOf(value, new Map()));
}

function add(target: object, name: string, value: unknown): void {
  if (name in target) return;
  Object.defineProperty(target, name, { configurable: true, writable: true, value });
}

function at(this: ArrayLike<unknown>, index: number): unknown {
  const n = Math.trunc(index) || 0;
  return this[n < 0 ? this.length + n : n];
}

/** Plain data only: lists, objects, dates, maps and sets. */
function copyOf<T>(value: T, seen: Map<unknown, unknown>): T {
  if (typeof value === 'function') throw new TypeError('A function cannot be copied');
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return seen.get(value) as T;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    value.forEach((v, k) => copy.set(copyOf(k, seen), copyOf(v, seen)));
    return copy as T;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    value.forEach((v) => copy.add(copyOf(v, seen)));
    return copy as T;
  }
  const copy = (Array.isArray(value) ? new Array(value.length) : {}) as Record<string, unknown>;
  seen.set(value, copy);
  for (const [key, v] of Object.entries(value)) copy[key] = copyOf(v, seen);
  return copy as T;
}
