import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { getStoredToken, joinStampCard, linkStampCardToSession, storeToken } from './guestStampCard';

vi.mock('axios');
const mocked = axios as unknown as { post: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };

describe('guest stamp card', () => {
  beforeEach(() => {
    localStorage.clear();
    mocked.post = vi.fn();
  });

  it('keeps the card token per business', async () => {
    mocked.post.mockResolvedValue({ data: { token: 'a'.repeat(48), code: '123456', name: 'Ali', card: {} } });
    await joinStampCard('t1', ' Ali ', 's1');
    expect(mocked.post).toHaveBeenCalledWith(expect.stringContaining('/stamp-card/join'), {
      tenantId: 't1',
      name: 'Ali',
      sessionId: 's1',
    });
    expect(getStoredToken('t1')).toBe('a'.repeat(48));
    expect(getStoredToken('t2')).toBeNull();
  });

  it('links the stored card to a visit once, and forgets a card the server no longer knows', async () => {
    storeToken('t1', 'b'.repeat(48));
    mocked.post.mockResolvedValueOnce({ data: { linked: true } });
    await linkStampCardToSession('t1', 'sess-1');
    await linkStampCardToSession('t1', 'sess-1');
    expect(mocked.post).toHaveBeenCalledTimes(1);

    mocked.post.mockRejectedValueOnce({ response: { status: 401 } });
    await linkStampCardToSession('t1', 'sess-2');
    expect(getStoredToken('t1')).toBeNull();
  });

  it('does nothing without a card', async () => {
    await linkStampCardToSession('t9', 'sess-3');
    expect(mocked.post).not.toHaveBeenCalled();
  });
});
