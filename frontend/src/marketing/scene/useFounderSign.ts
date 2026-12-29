import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../lib/api';

/** On the sign until the first founder's name is there; the still pictures show it too. */
export const OPEN_SIGN = 'Adınız burada';
/** How long each founder's name stays up. */
export const TURN_MS = 6000;

/**
 * What the sign of the homepage restaurant says. The founding businesses take
 * turns, starting with a random one so that each is seen first as often as the
 * others. Names are put up in the superadmin panel, with the owner's consent.
 */
export function useFounderSign(): string {
  const { data: names = [] } = useQuery({
    queryKey: ['marketing', 'founders'],
    queryFn: async () => (await api.get<{ names: string[] }>('/public-stats/founders')).data.names,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const [turn, setTurn] = useState(() => Math.floor(Math.random() * 1000));

  const many = names.length > 1;
  useEffect(() => {
    if (!many || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setTurn((n) => n + 1), TURN_MS);
    return () => window.clearInterval(id);
  }, [many]);

  return names.length ? names[turn % names.length] : OPEN_SIGN;
}
