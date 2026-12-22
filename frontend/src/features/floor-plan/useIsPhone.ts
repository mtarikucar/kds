import { useEffect, useState } from 'react';

const QUERY = '(max-width: 639px)';

/** Narrower than Tailwind's `sm`. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => !!window.matchMedia?.(QUERY).matches);
  useEffect(() => {
    const list = window.matchMedia?.(QUERY);
    if (!list) return;
    const read = () => setPhone(list.matches);
    list.addEventListener('change', read);
    return () => list.removeEventListener('change', read);
  }, []);
  return phone;
}
