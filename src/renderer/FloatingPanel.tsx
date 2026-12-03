import React, { useEffect, useRef } from 'react';
import { X } from './icons';

/**
 * FloatingPanel — the ONE reusable floating-panel system for NX Cartoon
 * Studio (Boss's UI rule, 2026-12-03): everything except the editable
 * workspace (preview + timeline) opens as a float over a blurred backdrop.
 * Panels are store-driven (useStore.openPanel); the registry lives in
 * App.tsx and renders content through this shell — no hand-rolled modals.
 *
 * Variants:
 *  - center: medium-large centered modal (Export, NVIDIA, Settings, Home)
 *  - wide:   large centered modal (Animation Studio)
 *  - left:   floating sheet anchored left (libraries)
 *  - right:  floating sheet anchored right (Properties, AI Auto Edit)
 */
export type PanelVariant = 'center' | 'wide' | 'left' | 'right';

interface Props {
  title: string;
  icon?: React.ReactNode;
  variant: PanelVariant;
  onClose: () => void;
  children: React.ReactNode;
}

const VARIANT_CLASS: Record<PanelVariant, string> = {
  center: 'nx-float-center left-1/2 top-1/2 w-[min(780px,94vw)] max-h-[88vh]',
  wide: 'nx-float-center left-1/2 top-1/2 w-[min(1140px,96vw)] max-h-[90vh]',
  left: 'nx-float-left left-[76px] top-[60px] bottom-[38px] w-[min(360px,92vw)]',
  right: 'nx-float-right right-[64px] top-[60px] bottom-[38px] w-[min(380px,92vw)]',
};

export default function FloatingPanel({ title, icon, variant, onClose, children }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = React.useState(false);
  const closeTimer = useRef<number>(0);

  // Smooth close: play the exit motion, then actually unmount via onClose.
  const requestClose = React.useCallback(() => {
    setClosing(true);
    closeTimer.current = window.setTimeout(onClose, 150);
  }, [onClose]);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // Focus the panel (or its first focusable element) on open.
    const first = panel?.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    (first || panel)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); requestClose(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
        .filter(el => !el.hasAttribute('disabled') && el.offsetParent !== null);
      if (focusables.length === 0) return;
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      prevFocus?.focus?.();
    };
  }, [requestClose]);

  return (
    <div className={`fixed inset-0 z-40 ${closing ? 'nx-float-closing' : ''}`} role="presentation">
      {/* Backdrop: full-window blur + dark tint; the editor behind is inert
          because this overlay captures every pointer event. */}
      <div
        className="nx-backdrop absolute inset-0"
        onClick={requestClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`nx-float-panel absolute flex flex-col overflow-hidden outline-none ${VARIANT_CLASS[variant]}`}
      >
        <div className="flex items-center gap-2 px-4 py-3 shrink-0 border-b border-[#3A3490]"
          style={{ background: 'linear-gradient(90deg, rgba(124,58,237,.35), rgba(37,99,235,.18) 60%, transparent)' }}>
          {icon}
          <span className="font-bold text-[14.5px] flex-1 truncate">{title}</span>
          <button onClick={requestClose} aria-label={`Close ${title}`} title="Close (Esc)"
            className="p-1.5 rounded-lg hover:bg-nx-panel3 text-nx-muted hover:text-white transition-colors">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto min-h-0">
          {children}
        </div>
      </div>
    </div>
  );
}
