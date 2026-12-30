const RETRY_DELAYS_MS = [3000, 5000, 8000, 12000, 15000];
const PROBE_TIMEOUT_MS = 8000;
const RECONNECT_EMIT_COOLDOWN_MS = 10000;
const RECENT_SUCCESS_GUARD_MS = 6000;

let serverStatus = 'online'; // 'online' | 'waking'
let retryAttempt = 0;
let retryTimer = null;
let probeInFlight = null;
let lastServerSuccessAt = 0;
let lastReconnectEmitAt = 0;
let windowListenersAttached = false;

const getHealthProbeUrl = () => {
  const apiBase =
    (typeof process !== 'undefined' && process.env?.REACT_APP_API_URL) || '/api';
  const normalized = String(apiBase).replace(/\/$/, '');
  return `${normalized}/admin/public-settings`;
};

const emitEvent = (name, detail) => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
};

const clearRetryTimer = () => {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
};

export const isTransientServerError = (error) => {
  if (!error) return false;
  if (error.code === 'ERR_CANCELED' || error.name === 'CanceledError') return false;
  const status = error.response?.status;
  if (typeof status === 'number') {
    return (
      status === 502 ||
      status === 503 ||
      status === 504 ||
      status === 520 ||
      status === 521 ||
      status === 522 ||
      status === 524
    );
  }
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return true;
  if (!error.response && error.request) return true;
  return false;
};

export const getServerStatus = () => serverStatus;

const scheduleNextProbe = () => {
  if (typeof window === 'undefined') return;
  clearRetryTimer();
  const delay = RETRY_DELAYS_MS[Math.min(retryAttempt, RETRY_DELAYS_MS.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (serverStatus !== 'waking') return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      scheduleNextProbe();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      scheduleNextProbe();
      return;
    }
    probeServer();
  }, delay);
};

export const probeServer = async () => {
  if (probeInFlight) return probeInFlight;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;

  probeInFlight = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS) : null;
    try {
      const res = await fetch(getHealthProbeUrl(), {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        signal: controller?.signal,
      });
      if (res && res.status < 500) {
        markServerUp();
        return true;
      }
      if (serverStatus === 'waking') scheduleNextProbe();
      return false;
    } catch {
      if (serverStatus === 'waking') scheduleNextProbe();
      return false;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      probeInFlight = null;
    }
  })();

  return probeInFlight;
};

const ensureWindowListeners = () => {
  if (windowListenersAttached || typeof window === 'undefined') return;
  windowListenersAttached = true;

  window.addEventListener('online', () => {
    if (serverStatus === 'waking') {
      retryAttempt = 0;
      probeServer();
    }
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && serverStatus === 'waking') {
        retryAttempt = 0;
        probeServer();
      }
    });
  }
};

export const markServerDown = () => {
  if (typeof window === 'undefined') return;
  // If any HTTP request reached the server recently, the server is awake (avoid false wake-up loops)
  if (lastServerSuccessAt > 0 && Date.now() - lastServerSuccessAt < RECENT_SUCCESS_GUARD_MS) {
    return;
  }

  ensureWindowListeners();

  if (serverStatus !== 'waking') {
    serverStatus = 'waking';
    retryAttempt = 0;
    emitEvent('graxion-server-status', { status: 'waking' });
  }

  if (!retryTimer && !probeInFlight) {
    scheduleNextProbe();
  }
};

export const markServerUp = () => {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  lastServerSuccessAt = now;

  const wasWaking = serverStatus === 'waking';
  clearRetryTimer();
  retryAttempt = 0;

  if (!wasWaking) return;

  serverStatus = 'online';
  emitEvent('graxion-server-status', { status: 'online', recovered: true });

  if (now - lastReconnectEmitAt >= RECONNECT_EMIT_COOLDOWN_MS) {
    lastReconnectEmitAt = now;
    emitEvent('graxion-server-reconnected', { timestamp: now });
  }
};

export const onServerReconnected = (handler) => {
  if (typeof window === 'undefined' || typeof handler !== 'function') return () => {};
  const listener = (e) => handler(e?.detail);
  window.addEventListener('graxion-server-reconnected', listener);
  return () => window.removeEventListener('graxion-server-reconnected', listener);
};

export const onServerStatusChange = (handler) => {
  if (typeof window === 'undefined' || typeof handler !== 'function') return () => {};
  const listener = (e) => handler(e?.detail);
  window.addEventListener('graxion-server-status', listener);
  return () => window.removeEventListener('graxion-server-status', listener);
};
