import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Table } from '../../types';

/**
 * Opens the table named in `/pos?table=<id>`, exactly as if it had been tapped
 * on the floor. Waits for a fresh table list (`ready`), because the status
 * decides what opens, and then drops the parameter so that a reload or "back to
 * tables" does not open it again.
 */
export function useTableLink(tables: Table[] | undefined, ready: boolean, open: (table: Table) => void) {
  const [params, setParams] = useSearchParams();
  const id = params.get('table');
  useEffect(() => {
    if (!id || !ready || !tables) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('table');
        return next;
      },
      { replace: true },
    );
    const table = tables.find((tb) => tb.id === id);
    if (table) open(table);
    // `open` is a new function on every render; the link is followed once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready, tables]);
}
