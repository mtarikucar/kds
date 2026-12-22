import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Lifts a dialog out of the box it was opened from, above everything else.
 * For dialogs opened from panels that float over a picture: those panels have
 * a stacking order of their own, and would keep the dialog underneath.
 */
export default function OnTop({ children }: { children: ReactNode }) {
  return createPortal(<div className="relative z-[70]">{children}</div>, document.body);
}
