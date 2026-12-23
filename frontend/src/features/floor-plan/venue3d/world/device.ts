import type { Hints } from '../streetRule';

/** What the browser tells about the device and how it is doing; every bit of it may be missing. */

interface Battery extends EventTarget {
  charging: boolean;
  level: number;
}
type Pressure = 'nominal' | 'fair' | 'serious' | 'critical';
interface PressureObserver {
  observe(source: 'cpu', options?: { sampleInterval: number }): Promise<void>;
  disconnect(): void;
}
interface Extras {
  deviceMemory?: number;
  getBattery?: () => Promise<Battery>;
}

const EMPTY = 0.2;
/** This long the processor has to be short of time before it counts. */
const PATIENCE_MS = 5000;

/** The processor plays the graphics chip: no device with this has time to spare. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

function chipName(gl: WebGL2RenderingContext): string {
  const plain = String(gl.getParameter(gl.RENDERER));
  // Some browsers only say who they are and keep the chip for those who ask.
  const more = /^(webkit|mozilla)/i.test(plain) && gl.getExtension('WEBGL_debug_renderer_info');
  return more ? String(gl.getParameter(more.UNMASKED_RENDERER_WEBGL)) : plain;
}

export class Device {
  private software: boolean;
  private memory = (navigator as Extras).deviceMemory;
  private empty = false;
  /** Since when the processor is short of time. */
  private short: number | null = null;
  private stop: (() => void)[] = [];
  private gone = false;

  constructor(gl: WebGL2RenderingContext) {
    this.software = SOFTWARE.test(chipName(gl));
    this.watchBattery();
    this.watchProcessor();
  }

  hints(now = performance.now()): Hints {
    const { software, memory, empty, short } = this;
    return { software, memory, empty, strained: short !== null && now - short > PATIENCE_MS };
  }

  private watchBattery() {
    const known = (navigator as Extras).getBattery?.();
    known?.then((battery) => {
      if (this.gone) return;
      const read = () => {
        this.empty = !battery.charging && battery.level <= EMPTY;
      };
      read();
      for (const what of ['levelchange', 'chargingchange']) battery.addEventListener(what, read);
      this.stop.push(() => ['levelchange', 'chargingchange'].forEach((what) => battery.removeEventListener(what, read)));
    }).catch(() => undefined);
  }

  private watchProcessor() {
    const { PressureObserver: Observer } = window as { PressureObserver?: new (tell: (records: { state: Pressure }[]) => void) => PressureObserver };
    if (!Observer) return;
    const observer = new Observer((records) => {
      const { state } = records[records.length - 1];
      if (state !== 'serious' && state !== 'critical') this.short = null;
      else this.short ??= performance.now();
    });
    this.stop.push(() => observer.disconnect());
    observer.observe('cpu', { sampleInterval: 2000 }).catch(() => undefined);
  }

  dispose() {
    this.gone = true;
    for (const s of this.stop.splice(0)) s();
  }
}
