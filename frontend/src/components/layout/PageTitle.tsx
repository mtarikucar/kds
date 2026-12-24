import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Where the shell's header wants the title and the main action of the open page. */
export interface HeaderSlots {
  title: HTMLElement | null;
  actions: HTMLElement | null;
}

export const HeaderSlotsContext = createContext<HeaderSlots | null>(null);

/**
 * The page's one h1. Written where the page is, shown in the header; a page
 * rendered outside the shell shows it in place.
 */
export function PageTitle({ children }: { children: ReactNode }) {
  const slots = useContext(HeaderSlotsContext);
  const title = (
    <h1 className="page-title">
      {children}
    </h1>
  );
  if (!slots) return title;
  return slots.title && createPortal(title, slots.title);
}

/** The page's main action, next to the title. On a phone it gets a row of its own. */
export function PageActions({ children }: { children: ReactNode }) {
  const slots = useContext(HeaderSlotsContext);
  if (!slots) return <div className="flex flex-wrap items-center gap-2">{children}</div>;
  return slots.actions && createPortal(children, slots.actions);
}
