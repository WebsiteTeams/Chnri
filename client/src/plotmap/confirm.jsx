/** Promise-based confirmation, same call shape as PlotMapper's ConfirmContext:
 *    const confirm = useConfirm();
 *    if (await confirm({ title: 'Delete?', message: '...' })) { ... }
 *  <ConfirmProvider> shows it as a dialog in the mapping screens; without one
 *  the browser's own is used. */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle } from 'lucide-react';

const plain = ({ title, message } = {}) => Promise.resolve(window.confirm([title, message].filter(Boolean).join('\n\n')));

const ConfirmContext = createContext(plain);

export const useConfirm = () => useContext(ConfirmContext);

function ConfirmDialog({ title, message, confirmText = 'Confirm', cancelText = 'Cancel', danger = true, answer }) {
  const box = useRef(null);
  const Icon = danger ? AlertTriangle : HelpCircle;

  useEffect(() => {
    const before = document.activeElement;
    // the safe button has the focus
    box.current?.querySelector(danger ? '[data-cancel]' : '[data-ok]')?.focus();
    // heard first, so Escape closes only this and not a dialog underneath
    const keys = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); answer(false); }
      if (e.key === 'Tab') {
        const buttons = [...box.current.querySelectorAll('button')];
        const i = buttons.indexOf(document.activeElement);
        e.preventDefault();
        buttons[(i + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
      }
    };
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('keydown', keys, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [answer, danger]);

  return createPortal(
    <div className="pm-root pm-backdrop fixed inset-0 z-[140] flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
         onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex gap-3">
          <span className={`flex h-10 w-10 flex-none items-center justify-center rounded-full ${danger ? 'bg-red-50 text-red-600' : 'bg-pm-100 text-pm-600'}`}>
            <Icon size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {message && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{message}</p>}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" data-cancel className="pm-btn-secondary" onClick={() => answer(false)}>{cancelText}</button>
          <button type="button" data-ok className={danger ? 'pm-btn-danger' : 'pm-btn-primary'} onClick={() => answer(true)}>{confirmText}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function ConfirmProvider({ children }) {
  const [asking, setAsking] = useState(null);
  const pending = useRef(null);

  const confirm = useCallback((options = {}) => new Promise((resolve) => {
    pending.current?.(false);
    pending.current = resolve;
    setAsking(options);
  }), []);

  const answer = useCallback((value) => {
    pending.current?.(value);
    pending.current = null;
    setAsking(null);
  }, []);

  useEffect(() => () => pending.current?.(false), []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {asking && <ConfirmDialog {...asking} answer={answer} />}
    </ConfirmContext.Provider>
  );
}
