import { describe, expect, it } from 'vitest';
import { pickCallerIdPort } from './DesktopHardwareBoot';
import { toModalInitialData } from './HardwareDevicesSection';

describe('pickCallerIdPort', () => {
  it('reads the COM port of the enabled caller-ID row', () => {
    expect(
      pickCallerIdPort([
        { id: 'p', device_type: 'THERMAL_PRINTER', connection: { config: { port: 9100 } } },
        {
          id: 'c',
          device_type: 'CALLER_ID',
          enabled: true,
          connection: { connection_type: 'Serial', config: { port: 'COM4', baud_rate: '1200' } },
        },
      ]),
    ).toEqual({ port: 'COM4', baudRate: 1200 });
  });

  it('returns null without a caller-ID row or port', () => {
    expect(pickCallerIdPort([])).toBeNull();
    expect(
      pickCallerIdPort([{ id: 'c', device_type: 'CALLER_ID', connection: { config: {} } }]),
    ).toBeNull();
    expect(
      pickCallerIdPort([
        { id: 'c', device_type: 'CALLER_ID', enabled: false, connection: { config: { port: 'COM4' } } },
      ]),
    ).toBeNull();
  });
});

describe('toModalInitialData', () => {
  it('flattens a saved LAN printer row for editing', () => {
    expect(
      toModalInitialData({
        provider: 'Mutfak',
        name: 'Mutfak',
        integrationType: 'THERMAL_PRINTER',
        config: {
          connection_type: 'Network',
          connection_config: { ip_address: '192.168.1.50', port: 9100, protocol: 'Tcp' },
          auto_connect: true,
        },
      }),
    ).toMatchObject({
      name: 'Mutfak',
      device_type: 'THERMAL_PRINTER',
      connection_type: 'Network',
      ip_address: '192.168.1.50',
      port: 9100,
      protocol: 'Tcp',
    });
  });

  it('keeps a serial port name out of the numeric port field', () => {
    const d = toModalInitialData({
      integrationType: 'CALLER_ID',
      config: { connection_type: 'Serial', connection_config: { port: 'COM3', baud_rate: 9600 } },
    });
    expect(d.serial_port).toBe('COM3');
    expect(d.port).toBeUndefined();
  });
});
