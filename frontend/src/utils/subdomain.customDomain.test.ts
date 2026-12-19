import { describe, expect, it } from 'vitest';
import { isCustomDomainHost } from './subdomain';

describe('isCustomDomainHost', () => {
  it('treats a foreign public hostname as a restaurant domain', () => {
    expect(isCustomDomainHost('menu.restoran.com')).toBe(true);
    expect(isCustomDomainHost('Siparis.Cafe.com.tr')).toBe(true);
  });
  it('ignores our own, local and IP hosts', () => {
    expect(isCustomDomainHost('hummytummy.com')).toBe(false);
    expect(isCustomDomainHost('demo.hummytummy.com')).toBe(false);
    expect(isCustomDomainHost('demo.staging.hummytummy.com')).toBe(false);
    expect(isCustomDomainHost('localhost')).toBe(false);
    expect(isCustomDomainHost('127.0.0.1')).toBe(false);
    expect(isCustomDomainHost('pos.local')).toBe(false);
  });
});
