import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ native: true, kept: new Map<string, string>(), slowSave: false }));
vi.mock('./platform', () => ({ isNativeApp: () => h.native, nativePlatform: () => (h.native ? 'ios' : null) }));
vi.mock('./plugins', () => ({
  Hummy: {
    secureGet: async ({ key }: { key: string }) => ({ value: h.kept.get(key) ?? null }),
    secureSet: async ({ key, value }: { key: string; value: string }) => {
      if (h.slowSave) await new Promise((r) => setTimeout(r, 20));
      h.kept.set(key, value);
    },
    secureRemove: async ({ key }: { key: string }) => void h.kept.delete(key),
  },
}));
const post = vi.hoisted(() => vi.fn());
vi.mock('axios', async (original) => {
  const actual = await original<typeof import('axios')>();
  return { ...actual, default: Object.assign(Object.create(actual.default), { post }) };
});

import { AxiosError } from 'axios';
import { isSessionOver, refreshSession, SessionEndedError } from '../refreshSession';
import { forgetRefreshToken, keepSession, readRefreshToken, saveRefreshToken } from './session';

beforeEach(() => {
  h.native = true;
  h.slowSave = false;
  h.kept.clear();
  post.mockReset();
});

describe('phone session', () => {
  it('puts the refresh token away and takes it out of the answer', async () => {
    const answer = { accessToken: 'a', refreshToken: 'r1' };
    await keepSession(answer);
    expect(answer).toEqual({ accessToken: 'a' });
    expect(await readRefreshToken()).toBe('r1');
  });

  it('leaves the answer alone on the web', async () => {
    h.native = false;
    const answer = { refreshToken: 'r1' };
    await keepSession(answer);
    expect(answer.refreshToken).toBe('r1');
    expect(h.kept.size).toBe(0);
  });

  it('a sign-out is not undone by a save that was still running', async () => {
    h.slowSave = true;
    const save = saveRefreshToken('late');
    await Promise.all([save, forgetRefreshToken()]);
    expect(await readRefreshToken()).toBeNull();
  });
});

describe('refreshSession', () => {
  it('sends the stored token and keeps the new one before answering', async () => {
    await saveRefreshToken('r1');
    post.mockResolvedValue({ data: { accessToken: 'a2', refreshToken: 'r2' } });
    expect(await refreshSession()).toBe('a2');
    expect(post.mock.calls[0][1]).toEqual({ refreshToken: 'r1' });
    expect(post.mock.calls[0][2]).toMatchObject({ withCredentials: false });
    expect(h.kept.get('refresh-token')).toBe('r2');
  });

  it('asks once for two callers at the same moment', async () => {
    await saveRefreshToken('r1');
    post.mockResolvedValue({ data: { accessToken: 'a2', refreshToken: 'r2' } });
    expect(await Promise.all([refreshSession(), refreshSession()])).toEqual(['a2', 'a2']);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('uses the cookie, and no body, on the web', async () => {
    h.native = false;
    post.mockResolvedValue({ data: { accessToken: 'a' } });
    await refreshSession();
    expect(post.mock.calls[0][1]).toEqual({});
    expect(post.mock.calls[0][2]).toMatchObject({ withCredentials: true });
  });

  it('an empty phone has no session, and asks no server', async () => {
    await expect(refreshSession()).rejects.toBeInstanceOf(SessionEndedError);
    expect(post).not.toHaveBeenCalled();
  });
});

describe('isSessionOver', () => {
  const failed = (status?: number) =>
    new AxiosError('x', undefined, undefined, undefined, status ? ({ status } as never) : undefined);
  it('is true only when the server refused', () => {
    expect(isSessionOver(failed(401))).toBe(true);
    expect(isSessionOver(failed())).toBe(false);
    expect(isSessionOver(failed(429))).toBe(false);
    expect(isSessionOver(failed(503))).toBe(false);
  });
});
