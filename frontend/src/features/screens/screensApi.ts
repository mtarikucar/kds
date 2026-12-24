import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { isTauri } from '../../lib/tauri';
import { useAuthStore } from '../../store/authStore';
import type { User } from '../../types';

/** The devices that work by opening a page: what they show, and to whom. */
export const SCREEN_KINDS = ['kds_screen', 'tablet_waiter'] as const;
export type ScreenKind = (typeof SCREEN_KINDS)[number];
export const isScreenKind = (kind: string): kind is ScreenKind => (SCREEN_KINDS as readonly string[]).includes(kind);
export const screenHome = (kind: string) => (kind === 'tablet_waiter' ? '/pos' : '/kitchen');

/** What the owner opens on the other device. The desktop app has no web address of its own. */
export function screenAddress(code?: string): string {
  const origin = isTauri() ? 'https://hummytummy.com' : window.location.origin;
  return `${origin}/ekran${code ? `?kod=${code}` : ''}`;
}

const SCREEN_KEY = 'ht.screen';

/** The account this browser works under as a screen, if it is one. */
function screenAccount(): string | null {
  try {
    return localStorage.getItem(SCREEN_KEY);
  } catch {
    return null;
  }
}

interface ScreenSession {
  user: User;
  accessToken: string;
  screen: { id: string; kind: ScreenKind; name: string };
}

export const useBecomeScreen = () => {
  const queryClient = useQueryClient();
  const login = useAuthStore((s) => s.login);
  return useMutation({
    mutationFn: async (code: string): Promise<ScreenSession> => (await api.post('/auth/screen', { code })).data,
    onSuccess: (data) => {
      // Nothing of whoever used this browser before may stay on the screen.
      queryClient.clear();
      try {
        localStorage.setItem(SCREEN_KEY, data.user.id);
      } catch {
        /* private mode: the screen works, it just shows as offline later */
      }
      login(data.user, data.accessToken);
    },
  });
};

const ALIVE_EVERY_MS = 20_000;

/** Tells the branch page this screen is on, for as long as it is. */
export function useScreenAlive() {
  const userId = useAuthStore((s) => s.user?.id);
  const accessToken = useAuthStore((s) => s.accessToken);
  const isScreen = !!userId && !!accessToken && screenAccount() === userId;
  useEffect(() => {
    if (!isScreen) return;
    const tell = () => void api.post('/auth/screen/alive').catch(() => undefined);
    tell();
    const timer = setInterval(tell, ALIVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [isScreen]);
}
