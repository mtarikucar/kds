import { afterEach, describe, expect, it, vi } from 'vitest';
import { Device } from './device';

/** A graphics context that knows its chip by name; `shy`: it only tells when asked for more. */
const chip = (name: string, shy = false) => ({
  RENDERER: 1,
  getParameter: (what: number) => (what === 1 ? (shy ? 'WebKit WebGL' : name) : name),
  getExtension: (what: string) => (what === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
}) as unknown as WebGL2RenderingContext;

afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ['getBattery', 'deviceMemory']) Reflect.deleteProperty(navigator, k);
});

describe('Device', () => {
  it('tells a graphics chip from a processor that plays one', () => {
    const software = (name: string, shy?: boolean) => new Device(chip(name, shy)).hints().software;
    expect(software('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', true)).toBe(true);
    expect(software('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)', true)).toBe(true);
    expect(software('llvmpipe, or similar')).toBe(true);
    expect(software('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', true)).toBe(false);
    expect(software('Apple GPU', true)).toBe(false);
  });

  it('knows nothing more where the browser tells nothing', () => {
    expect(new Device(chip('Apple GPU')).hints()).toEqual({ software: false, memory: undefined, empty: false, strained: false });
  });

  it('follows the battery until nobody asks any more', async () => {
    const battery = Object.assign(new EventTarget(), { charging: false, level: 0.5 });
    Object.assign(navigator, { deviceMemory: 4, getBattery: () => Promise.resolve(battery) });
    const device = new Device(chip('Apple GPU'));
    await Promise.resolve();
    const turn = (to: Partial<typeof battery>, event: string) => {
      Object.assign(battery, to);
      battery.dispatchEvent(new Event(event));
      return device.hints();
    };
    expect(device.hints()).toMatchObject({ memory: 4, empty: false });
    expect(turn({ level: 0.2 }, 'levelchange').empty).toBe(true);
    expect(turn({ charging: true }, 'chargingchange').empty).toBe(false);
    device.dispose();
    expect(turn({ charging: false }, 'chargingchange').empty).toBe(false);
  });

  it('calls a device strained only when it has been short of time for a while', () => {
    let tell: (records: { state: string }[]) => void = () => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal('PressureObserver', class {
      constructor(cb: typeof tell) {
        tell = cb;
      }
      observe = () => Promise.reject(new Error('not allowed here'));
      disconnect = disconnect;
    });
    const device = new Device(chip('Apple GPU'));
    const now = performance.now();
    tell([{ state: 'nominal' }, { state: 'serious' }]);
    expect(device.hints(now + 2000).strained).toBe(false);
    tell([{ state: 'critical' }]);
    expect(device.hints(now + 6000).strained).toBe(true);
    tell([{ state: 'fair' }]);
    expect(device.hints(now + 60_000).strained).toBe(false);
    device.dispose();
    expect(disconnect).toHaveBeenCalled();
  });
});
