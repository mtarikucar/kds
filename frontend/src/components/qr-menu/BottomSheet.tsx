import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { registerSheet } from './sheetHistory';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Shown as the sheet's heading. Without one, pass `label`. */
  title?: string;
  label?: string;
  /** Pinned under the scrolling part (the action button). */
  footer?: ReactNode;
}

const EXIT_MS = 200;
const CLOSE_DRAG_PX = 90;
let locks = 0;

/**
 * Bottom sheet on phones, centred dialog from `sm` up.
 *
 * Only the grab handle drags: a sheet that moved from anywhere fought with
 * scrolling a long list of options. Escape, the backdrop, the close button and
 * the phone's back button all close it.
 */
const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  children,
  title,
  label,
  footer,
}) => {
  const { t } = useTranslation('common');
  const [mounted, setMounted] = useState(isOpen);
  const [dragY, setDragY] = useState(0);
  const dragStart = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  if (isOpen && !mounted) setMounted(true);

  useEffect(() => {
    if (isOpen) return;
    const timer = setTimeout(() => {
      setMounted(false);
      setDragY(0);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    locks += 1;
    document.documentElement.style.overflow = 'hidden';
    const unregister = registerSheet(() => closeRef.current());

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key !== 'Tab' || !panel.current) return;
      const stops = panel.current.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input,textarea,select',
      );
      if (!stops.length) return;
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement === edge || document.activeElement === panel.current) {
        if (document.activeElement === panel.current && !e.shiftKey) return;
        e.preventDefault();
        (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      unregister();
      locks -= 1;
      if (locks === 0) document.documentElement.style.overflow = '';
      before?.focus?.({ preventScroll: true });
    };
  }, [isOpen]);

  if (!mounted) return null;

  const endDrag = () => {
    if (dragStart.current === null) return;
    dragStart.current = null;
    if (dragY > CLOSE_DRAG_PX) onClose();
    else setDragY(0);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        aria-hidden="true"
        data-testid="sheet-backdrop"
        onClick={onClose}
        className={cn(
          'absolute inset-0 touch-none bg-black/50',
          isOpen ? 'animate-qr-fade-in' : 'opacity-0 transition-opacity duration-200',
        )}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title || label}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[92vh] max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-qr-surface text-qr-ink shadow-2xl outline-none sm:max-w-lg sm:rounded-3xl',
          isOpen ? 'animate-qr-sheet-in' : 'translate-y-full sm:translate-y-0 sm:opacity-0',
          dragStart.current === null && 'transition-[transform,opacity] duration-200',
        )}
        style={isOpen && dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div
          className="flex h-6 shrink-0 touch-none cursor-grab items-center justify-center sm:hidden"
          onPointerDown={(e) => {
            dragStart.current = e.clientY;
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (dragStart.current !== null) setDragY(Math.max(0, e.clientY - dragStart.current));
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span className="h-1 w-10 rounded-full bg-qr-line" />
        </div>
        {title && (
          <div className="flex shrink-0 items-start gap-3 px-5 pb-3 sm:pt-5">
            <h2 className="min-w-0 flex-1 pt-1.5 text-xl font-bold leading-7">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('app.close', 'Close')}
              className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-qr-muted"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          style={footer ? undefined : { paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {children}
        </div>
        {footer && (
          <div
            className="shrink-0 border-t border-qr-line bg-qr-surface px-5 pt-3"
            style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export default BottomSheet;
