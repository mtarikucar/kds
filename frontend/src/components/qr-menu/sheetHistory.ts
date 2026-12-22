/**
 * Phone "back" closes the open sheet instead of leaving the menu.
 *
 * One extra history entry is shared by all sheets. It is pushed when the first
 * sheet opens and taken back when the last one closes, a tick later, so a
 * sheet that hands over to another one (or StrictMode's double mount) never
 * shuffles the history underneath the reader.
 */
const open = new Map<symbol, () => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

const onTop = () => !!(window.history.state as { qrSheet?: boolean } | null)?.qrSheet;

function settle() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (open.size > 0 && !onTop()) {
      window.history.pushState({ ...window.history.state, qrSheet: true }, '');
    } else if (open.size === 0 && onTop()) {
      window.history.back();
    }
  }, 0);
}

function handlePop() {
  if (onTop()) return;
  const last = [...open.values()].pop();
  last?.();
}

export function registerSheet(close: () => void): () => void {
  const id = Symbol('sheet');
  if (open.size === 0) window.addEventListener('popstate', handlePop);
  open.set(id, close);
  settle();
  return () => {
    open.delete(id);
    if (open.size === 0) window.removeEventListener('popstate', handlePop);
    settle();
  };
}
