/**
 * Read a weight from a USB/serial shop scale through the Web Serial API
 * (Chrome/Edge on desktop). Most counter scales (CAS, Dibal, Mettler,
 * Baykon...) stream or answer lines such as "ST,GS,+  0.450kg" or
 * "  450 g". We read for a short while and keep the last stable number.
 */

type SerialPortLike = {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};

type SerialLike = {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(): Promise<SerialPortLike>;
};

const serial = (): SerialLike | undefined =>
  (navigator as unknown as { serial?: SerialLike }).serial;

export const scaleSupported = () => typeof navigator !== 'undefined' && !!serial();

/** Grams from one scale line, or null when the line has no weight. */
export function parseScaleLine(line: string): number | null {
  const m = /([-+]?\s*\d+(?:[.,]\d+)?)\s*(kg|g)?\b/i.exec(line.replace(/\s+(?=\d)/, ''));
  if (!m) return null;
  const value = Number(m[1].replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = (m[2] ?? '').toLowerCase();
  // No unit: a decimal number is kg, an integer is grams.
  const grams = unit === 'g' || (!unit && !/[.,]/.test(m[1])) ? value : value * 1000;
  return Math.round(grams);
}

/**
 * Ask the scale for a weight. The first call shows the browser's port
 * picker (needs a click); later calls reuse the chosen port.
 */
export async function readScaleGrams(timeoutMs = 2500, baudRate = 9600): Promise<number> {
  const s = serial();
  if (!s) throw new Error('unsupported');
  const [known] = await s.getPorts();
  const port = known ?? (await s.requestPort());
  await port.open({ baudRate });
  try {
    // Many scales answer a weight request ("W" or ENQ); harmless for
    // streaming scales.
    if (port.writable) {
      const w = port.writable.getWriter();
      await w.write(new TextEncoder().encode('W\r\n'));
      w.releaseLock();
    }
    if (!port.readable) throw new Error('no-data');
    const reader = port.readable.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let last: number | null = null;
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        const chunk = await Promise.race([
          reader.read(),
          new Promise<{ value: undefined; done: true }>((r) =>
            setTimeout(() => r({ value: undefined, done: true }), Math.max(0, deadline - Date.now())),
          ),
        ]);
        if (chunk.done || !chunk.value) break;
        buf += decoder.decode(chunk.value, { stream: true });
        const lines = buf.split(/\r?\n|\r/);
        buf = lines.pop() ?? '';
        for (const l of lines) {
          const g = parseScaleLine(l);
          if (g !== null) last = g;
        }
        if (last !== null && lines.length > 0) break;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (last === null) {
      const g = parseScaleLine(buf);
      if (g !== null) last = g;
    }
    if (last === null) throw new Error('no-data');
    return last;
  } finally {
    await port.close().catch(() => undefined);
  }
}
