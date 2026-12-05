import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

// The page behind stops scrolling while any dialog is open. Counted, so
// dialogs may close in any order.
const locks = new WeakMap();
function lockScroll(doc) {
  const held = locks.get(doc) || { count: 0, was: doc.body.style.overflow };
  held.count += 1;
  locks.set(doc, held);
  doc.body.style.overflow = 'hidden';
  return () => {
    held.count -= 1;
    if (!held.count) { doc.body.style.overflow = held.was; locks.delete(doc); }
  };
}

/**
 * variant="center" is a normal dialog. variant="drawer" slides in from the right
 * on desktop and becomes a bottom sheet on mobile.
 */
export default function Modal({ open, onClose, title, children, size = 'md', variant = 'center', footer, container }) {
  // `container`: any element in the document the dialog should open in
  // (defaults to this window's document).
  const doc = container?.ownerDocument || document;

  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  // Focus moves into the dialog (so the editor's shortcuts stay out of it) and
  // goes back where it was afterwards.
  useEffect(() => {
    if (!open) return undefined;
    const before = doc.activeElement;
    if (!box.current?.contains(doc.activeElement)) box.current?.focus({ preventScroll: true });
    const unlock = lockScroll(doc);
    const handleKey = (e) => e.key === 'Escape' && close.current?.();
    doc.addEventListener('keydown', handleKey);
    return () => {
      doc.removeEventListener('keydown', handleKey);
      unlock();
      before?.focus?.({ preventScroll: true });
    };
  }, [open, doc]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  return createPortal(
    <div
      data-drawer={isDrawer || undefined}
      className={`pm-root pm-backdrop fixed inset-0 z-[120] flex bg-slate-900/50 ${
        isDrawer ? 'items-end justify-end sm:items-stretch' : 'items-end justify-center sm:items-center sm:p-4'
      }`}
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`flex max-h-[92vh] w-full flex-col bg-white shadow-2xl ${
          isDrawer
            ? 'rounded-t-2xl sm:h-full sm:max-h-none sm:max-w-lg sm:rounded-none'
            : `rounded-t-2xl sm:rounded-2xl ${SIZES[size]}`
        }`}
      >
        {title && (
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-500 hover:bg-slate-100" aria-label="Close">
              <X size={20} />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    doc.body
  );
}
