import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Table } from '../../types';
import { useTableLink } from './useTableLink';

const tables = [{ id: 't1' }, { id: 't2' }] as Table[];

function setup(url: string, initial: { tables?: Table[]; ready: boolean }) {
  const open = vi.fn();
  const view = renderHook(
    (p: { tables?: Table[]; ready: boolean }) => {
      useTableLink(p.tables, p.ready, open);
      return useLocation().search;
    },
    { initialProps: initial, wrapper: ({ children }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter> },
  );
  return { open, ...view };
}

describe('useTableLink', () => {
  it('waits for a fresh list, opens the table once and drops the parameter', () => {
    const { open, rerender, result } = setup('/pos?table=t2&coach=1', { tables, ready: false });
    expect(open).not.toHaveBeenCalled();
    rerender({ tables, ready: true });
    rerender({ tables: [...tables], ready: true });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(tables[1]);
    expect(result.current).toBe('?coach=1');
  });

  it('ignores a table that is not there, and a plain /pos', () => {
    expect(setup('/pos?table=gone', { tables, ready: true }).open).not.toHaveBeenCalled();
    expect(setup('/pos', { tables, ready: true }).open).not.toHaveBeenCalled();
  });
});
