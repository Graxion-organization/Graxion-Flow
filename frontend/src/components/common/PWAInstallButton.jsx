import React, { useState } from 'react';
import { Download, Smartphone, Share, PlusSquare, X, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export default function PWAInstallButton({ variant = 'header', isDark = false, className = '' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Hide automatically when already running as an installed standalone app
  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (accepted) {
          toast.success('Graxion Flow app installed!');
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    // Show clean native install guide for iOS Safari or browsers where prompt hasn't fired yet
    setShowGuide(true);
  };

  const buttonClasses =
    variant === 'pill'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-bold rounded-full border border-blue-200 dark:border-blue-500/30 bg-blue-50/90 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-all shadow-xs active:scale-95'
      : variant === 'mobile-icon'
      ? `p-2 rounded-xl transition-all border ${
          isDark
            ? 'bg-blue-500/15 border-blue-500/30 text-blue-300 hover:bg-blue-500/25'
            : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
        }`
      : `inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
          isDark
            ? 'bg-blue-500/15 border-blue-500/30 text-blue-300 hover:bg-blue-500/25'
            : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
        }`;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        title="Install Graxion Flow App"
        aria-label="Install App"
        className={`${buttonClasses} ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        {variant !== 'mobile-icon' && <span>{installing ? 'Installing...' : 'Install App'}</span>}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-900 to-blue-600 flex items-center justify-center text-white shadow-sm">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Install Graxion Flow
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Launch directly from your home screen
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-sm text-slate-700 dark:text-slate-200">
              {isIOS ? (
                <>
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                    <Share className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-xs text-slate-900 dark:text-white">1. Tap Share in Safari</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Safari ke bottom toolbar me <strong>Share</strong> icon par tap karein.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                    <PlusSquare className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-xs text-slate-900 dark:text-white">2. Add to Home Screen</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Scroll karke <strong>Add to Home Screen</strong> select karein aur <strong>Add</strong> par tap karein.
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/5">
                    <Download className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-xs text-slate-900 dark:text-white">
                        Chrome / Edge (Android & Desktop)
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Browser address bar me <strong>Install</strong> icon ya top-right <strong>⋮ Menu → Install app / Add to Home screen</strong> par click karein.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-semibold px-1">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Full-screen native experience & instant launch
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-white/5 border-t border-slate-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 text-white text-xs font-bold transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
