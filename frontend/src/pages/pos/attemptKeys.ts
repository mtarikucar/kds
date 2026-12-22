import { useRef } from 'react';

/**
 * Idempotency keys that last as long as the attempt does.
 *
 * The same request tried again (a double tap, or the answer to the first one
 * got lost) keeps its key, so the server recognises it instead of ordering or
 * charging twice. A different request, or one made after a success, gets a new
 * key.
 */
export function createAttemptKeys(generateId: () => string = () => crypto.randomUUID()) {
  const open = new Map<string, { fingerprint: string; key: string }>();
  return {
    keyFor(action: string, request: unknown): string {
      const fingerprint = JSON.stringify(request);
      const known = open.get(action);
      if (known?.fingerprint === fingerprint) return known.key;
      const key = generateId();
      open.set(action, { fingerprint, key });
      return key;
    },
    done(action: string): void {
      open.delete(action);
    },
  };
}

export function useAttemptKeys() {
  const ref = useRef<ReturnType<typeof createAttemptKeys>>();
  ref.current ??= createAttemptKeys();
  return ref.current;
}
