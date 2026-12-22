import React, { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { AlertTriangle, HelpCircle } from 'lucide-react';

/**
 * Global promise-based confirmation dialog store.
 * Usage: const ok = await confirmAction({ title, message, confirmLabel, tone: 'danger' });
 */
export const useConfirmStore = create((set, get) => ({
  request: null,
  open: (options) =>
    new Promise((resolve) => {
      const current = get().request;
      if (current?.resolve) {
        current.resolve(false);
      }
      set({
        request: {
          title: options?.title || 'Confirm action',
          message: options?.message || 'Are you sure you want to continue?',
          confirmLabel: options?.confirmLabel || 'Confirm',
          cancelLabel: options?.cancelLabel || 'Cancel',
          tone: options?.tone || 'danger',
          resolve,
        },
      });
    }),
  close: (result) => {
    const current = get().request;
    set({ request: null });
    if (current?.resolve) {
      current.resolve(Boolean(result));
    }
  },
}));

export function confirmAction(messageOrOptions, overrides = {}) {
  if (typeof messageOrOptions === 'string') {
    const lower = messageOrOptions.toLowerCase();
    const isRestore = lower.includes('restore') || lower.includes('cancel the deletion');
    const isDisconnect = lower.includes('disconnect');
    const isRemove = lower.includes('remove');
    const isReset = lower.includes('reset');
    return useConfirmStore.getState().open({
      title: isRestore
        ? 'Restore account?'
        : isDisconnect
        ? 'Disconnect account?'
        : isRemove
        ? 'Remove item?'
        : isReset
        ? 'Reset campaign?'
        : 'Confirm deletion',
      message: messageOrOptions,
      confirmLabel: isRestore
        ? 'Restore'
        : isDisconnect
        ? 'Disconnect'
        : isRemove
        ? 'Remove'
        : isReset
        ? 'Reset'
        : 'Confirm',
      tone: isRestore ? 'primary' : 'danger',
      ...overrides,
    });
  }
  return useConfirmStore.getState().open(messageOrOptions);
}

export default function ConfirmDialogHost() {
  const { request, close } = useConfirmStore();
  const confirmBtnRef = useRef(null);

  useEffect(() => {
    if (!request) return undefined;
    const raf = window.requestAnimationFrame(() => {
      confirmBtnRef.current?.focus();
    });
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [request, close]);

  if (!request) return null;

  const isDanger = request.tone === 'danger';

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
        onClick={() => close(false)}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 shadow-2xl p-6 animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDanger
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                : 'bg-[#FF6A00]/10 text-[#FF6A00]'
            }`}
          >
            {isDanger ? <AlertTriangle size={20} /> : <HelpCircle size={20} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="confirm-dialog-title" className="text-base font-semibold leading-snug">
              {request.title}
            </h2>
            <p
              id="confirm-dialog-desc"
              className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed"
            >
              {request.message}
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => close(false)}
            className="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors min-h-[40px]"
          >
            {request.cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={() => close(true)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold text-white transition-colors min-h-[40px] ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-[#FF6A00] hover:bg-[#e55f00]'
            }`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
