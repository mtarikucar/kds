import { useEffect, useState } from 'react';

/** Does this CSS media query hold right now? Without support for it: no. */
export function useMediaQuery(query: string): boolean {
  const [holds, setHolds] = useState(() => !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const read = () => setHolds(list.matches);
    read();
    list.addEventListener('change', read);
    return () => list.removeEventListener('change', read);
  }, [query]);
  return holds;
}
