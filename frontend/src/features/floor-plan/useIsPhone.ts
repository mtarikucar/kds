import { useMediaQuery } from '../../hooks/useMediaQuery';

/** Narrower than Tailwind's `sm`. */
export const useIsPhone = () => useMediaQuery('(max-width: 639px)');
