import { toBase64 } from '../escposEncoder';

/** The receipt printer this phone prints to. Kept on the phone. */
export type PhonePrinter =
  | { kind: 'network'; host: string; port: number }
  | { kind: 'bluetooth'; address: string; name: string };

const KEY = 'ht.printer';

export function savedPrinter(): PhonePrinter | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as PhonePrinter | null;
  } catch {
    return null;
  }
}

export function savePrinter(printer: PhonePrinter | null): void {
  if (printer) localStorage.setItem(KEY, JSON.stringify(printer));
  else localStorage.removeItem(KEY);
}

export class NoPrinterError extends Error {}

export async function printOnPhone(bytes: Uint8Array): Promise<void> {
  const printer = savedPrinter();
  if (!printer) throw new NoPrinterError('no printer chosen');
  const { Hummy } = await import('./plugins');
  await Hummy.print({
    data: toBase64(bytes),
    ...(printer.kind === 'network'
      ? { host: printer.host, port: printer.port }
      : { address: printer.address }),
  });
}
