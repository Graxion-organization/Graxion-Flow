import { instagramAPI } from '../services/api';

const getAllowedCallbackOrigins = () => {
  const origins = new Set([window.location.origin]);
  const apiUrl = process.env.REACT_APP_API_URL;
  if (apiUrl && /^https?:\/\//i.test(apiUrl)) {
    try {
      origins.add(new URL(apiUrl).origin);
    } catch (_) {}
  }
  return origins;
};

/**
 * Opens Meta's official Instagram API with Instagram Login OAuth flow in a centered popup.
 * Handles postMessage verification (strict source + origin check) and popup-close polling.
 */
export async function launchInstagramLoginPopup({ onSuccess, onError, onFinally } = {}) {
  let popup = null;
  let pollTimer = null;
  let settled = false;

  const cleanup = () => {
    window.removeEventListener('message', handleMessage);
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const finish = (cb, arg) => {
    if (settled) return;
    settled = true;
    cleanup();
    if (typeof cb === 'function') cb(arg);
    if (typeof onFinally === 'function') onFinally();
  };

  const allowedOrigins = getAllowedCallbackOrigins();

  const handleMessage = (event) => {
    if (!event?.data || typeof event.data !== 'object') return;
    const { type } = event.data;
    if (type !== 'INSTAGRAM_OAUTH_SUCCESS' && type !== 'INSTAGRAM_OAUTH_ERROR') return;
    if (!allowedOrigins.has(event.origin)) return;
    if (popup && event.source && event.source !== popup) return;

    if (type === 'INSTAGRAM_OAUTH_SUCCESS') {
      finish(onSuccess, event.data);
    } else {
      finish(onError, event.data.error || 'Instagram Login failed. Please try again.');
    }
  };

  try {
    const res = await instagramAPI.getOAuthUrl();
    const authUrl = res.data?.data?.url;

    if (!authUrl) {
      finish(onError, 'Could not initialize Instagram Login URL.');
      return;
    }

    const width = 560;
    const height = 720;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

    window.addEventListener('message', handleMessage);

    popup = window.open(
      authUrl,
      'graxion_instagram_oauth',
      `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
    );

    if (!popup || popup.closed) {
      finish(
        onError,
        'Popup was blocked by your browser. Please allow popups for this site and click Connect with Instagram again.'
      );
      return;
    }

    popup.focus?.();

    pollTimer = setInterval(() => {
      if (!popup || popup.closed) {
        // Give postMessage a brief moment to arrive before treating closure as user cancellation
        setTimeout(() => {
          if (!settled) {
            finish(onError, null);
          }
        }, 350);
      }
    }, 400);
  } catch (err) {
    const message =
      err?.response?.data?.message ||
      err?.message ||
      'Failed to start Instagram Login. Please try again.';
    finish(onError, message);
  }
}

export function formatTokenExpiryLabel(tokenExpiry) {
  if (!tokenExpiry) return null;
  const expiryMs = new Date(tokenExpiry).getTime();
  if (Number.isNaN(expiryMs)) return null;
  const diffDays = Math.ceil((expiryMs - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return { text: 'Token expired', state: 'expired' };
  if (diffDays <= 10) return { text: `Expires in ${diffDays}d`, state: 'warning' };
  return { text: `Valid · ${diffDays}d left`, state: 'valid' };
}
