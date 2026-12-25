import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const open = vi.fn().mockResolvedValue(undefined);
vi.mock('./plugins', () => ({ Browser: { open: (o: unknown) => open(o) } }));

import { publicOrigin } from '../env';
import { installLinks, outsideAddress } from './links';

describe('outsideAddress', () => {
  it('keeps the pages of the app in the app', () => {
    expect(outsideAddress('/pos', false)).toBeNull();
  });

  it('shows our own page in a new window on the public site', () => {
    expect(outsideAddress('/qr-menu/abc?table=4', true)).toBe(`${publicOrigin()}/qr-menu/abc?table=4`);
  });

  it('sends other sites out and leaves tel:, mailto: and blob: alone', () => {
    expect(outsideAddress('https://example.com/a', false)).toBe('https://example.com/a');
    expect(outsideAddress('tel:+905551112233', false)).toBeNull();
    expect(outsideAddress('mailto:a@b.co', true)).toBeNull();
    expect(outsideAddress('blob:https://x/1', true)).toBeNull();
  });
});

describe('installLinks', () => {
  let remove: () => void;
  beforeEach(() => {
    open.mockClear();
    remove = installLinks();
  });
  afterEach(() => {
    remove();
    document.body.innerHTML = '';
  });

  it('opens an outside link over the app', async () => {
    document.body.innerHTML = '<a href="https://example.com/a"><b>x</b></a>';
    document.querySelector('b')!.click();
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith({ url: 'https://example.com/a' }));
  });

  it('covers window.open and gives it back afterwards', async () => {
    const mine = window.open;
    expect(window.open('https://example.com/b')).toBeNull();
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith({ url: 'https://example.com/b' }));
    remove();
    expect(window.open).not.toBe(mine);
  });
});
