import { describe, expect, it } from 'vitest';
import { contentPageUrl } from './contentPageUrl';

describe('contentPageUrl', () => {
  it('stays on the same host on the live site and staging', () => {
    expect(contentPageUrl('hummytummy.com', '/ozellikler/stok', '?a=1')).toBe(
      '/tr/ozellikler/stok?a=1',
    );
    expect(contentPageUrl('staging.hummytummy.com', '/cozumler')).toBe(
      '/tr/cozumler',
    );
  });

  it('goes to the live site where the content pages are not served', () => {
    for (const host of ['tauri.localhost', 'localhost', 'evilhummytummy.com']) {
      expect(contentPageUrl(host, '/ozellikler')).toBe(
        'https://hummytummy.com/tr/ozellikler',
      );
    }
  });
});
