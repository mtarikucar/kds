import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { restoreQueryCache, saveQueryCache } from './queryPersistence';
import { isOfflineError } from './offlineError';
import { AxiosError, AxiosHeaders } from 'axios';

describe('query cache persistence', () => {
  it('stores only allow-listed queries and restores them for the same user', () => {
    localStorage.clear();
    const a = new QueryClient();
    a.setQueryData(['products', {}, 'b1'], [{ id: 'p1' }]);
    a.setQueryData(['orders', {}, 'b1'], [{ id: 'o1' }]);
    saveQueryCache(a, 'v1:t:u');

    const b = new QueryClient();
    expect(restoreQueryCache(b, 'v1:t:u')).toBe(true);
    expect(b.getQueryData(['products', {}, 'b1'])).toEqual([{ id: 'p1' }]);
    expect(b.getQueryData(['orders', {}, 'b1'])).toBeUndefined();
  });

  it('drops the copy for another user or build', () => {
    localStorage.clear();
    const a = new QueryClient();
    a.setQueryData(['tables', 'b1'], [{ id: 't1' }]);
    saveQueryCache(a, 'v1:t:u');
    const b = new QueryClient();
    expect(restoreQueryCache(b, 'v1:t:other')).toBe(false);
    expect(b.getQueryData(['tables', 'b1'])).toBeUndefined();
  });
});

describe('isOfflineError', () => {
  const withStatus = (status: number) =>
    new AxiosError('x', 'E', undefined, undefined, {
      status, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data: {},
    });
  it('treats no answer and a dead origin as offline', () => {
    expect(isOfflineError(new AxiosError('Network Error', 'ERR_NETWORK'))).toBe(true);
    expect(isOfflineError(withStatus(502))).toBe(true);
    expect(isOfflineError(withStatus(504))).toBe(true);
  });
  it('treats real server answers and cancellations as not offline', () => {
    expect(isOfflineError(withStatus(400))).toBe(false);
    expect(isOfflineError(withStatus(401))).toBe(false);
    expect(isOfflineError(new AxiosError('canceled', 'ERR_CANCELED'))).toBe(false);
    expect(isOfflineError(new Error('x'))).toBe(false);
  });
});
