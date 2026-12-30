import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { getServerStatus, onServerStatusChange } from '../../utils/serverRecovery';

export default function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const [serverStatus, setServerStatus] = useState(() => getServerStatus());
  const [showRecovered, setShowRecovered] = useState(false);

  useEffect(() => {
    let hideTimer = null;
    const unsubscribe = onServerStatusChange((detail) => {
      const next = detail?.status || 'online';
      setServerStatus(next);
      if (next === 'online' && detail?.recovered) {
        setShowRecovered(true);
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => setShowRecovered(false), 2400);
      } else if (next === 'waking') {
        setShowRecovered(false);
        if (hideTimer) clearTimeout(hideTimer);
      }
    });
    return () => {
      unsubscribe();
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 left-4 z-[180] flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg"
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0 animate-pulse" />
        <span>Offline Mode — Showing cached app shell</span>
      </div>
    );
  }

  if (serverStatus === 'waking') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 left-4 z-[180] flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg"
      >
        <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
        <span>Server waking up… reconnecting automatically</span>
      </div>
    );
  }

  if (showRecovered) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 left-4 z-[180] flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg"
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Connected — Sections synced</span>
      </div>
    );
  }

  return null;
}
