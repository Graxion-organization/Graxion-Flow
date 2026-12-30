import { io } from 'socket.io-client';
import { markServerDown, markServerUp, getServerStatus } from './serverRecovery';

const getSocketUrl = () => {
  const envUrl = (typeof process !== 'undefined' && process.env?.REACT_APP_API_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL);
    
  if (envUrl && typeof envUrl === 'string' && envUrl.startsWith('http')) {
    return envUrl.replace(/\/api\/?$/, '').replace(/['"]/g, '').replace(/\/$/, '');
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }

  return 'http://localhost:5000';
};

const SOCKET_URL = getSocketUrl();

let socket = null;

const getCurrentToken = () => {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return localStorage.getItem('authToken') || localStorage.getItem('token');
};

/**
 * Returns the singleton socket instance.
 * Always creates a real Socket.IO client instance so event listeners attached
 * before or during authentication remain registered and active once connected.
 */
export const getSocket = () => {
  const token = getCurrentToken();

  if (socket) {
    if (token && !socket.connected && !socket.active) {
      socket.auth = { token };
      socket.connect();
    }
    return socket;
  }

  socket = io(SOCKET_URL, {
    autoConnect: Boolean(token),
    auth: (cb) => {
      cb({ token: getCurrentToken() });
    },
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    transports: ['polling', 'websocket'],
  });

  let hadDisconnectOrError = false;

  socket.on('connect', () => {
    const orgId = typeof window !== 'undefined' ? localStorage.getItem('organizationId') : null;
    if (orgId) {
      socket.emit('join_org', orgId);
    }
    if (hadDisconnectOrError || getServerStatus() === 'waking') {
      hadDisconnectOrError = false;
      markServerUp({ forceEmit: true });
    }
  });

  socket.on('disconnect', (reason) => {
    if (reason !== 'io client disconnect') {
      hadDisconnectOrError = true;
    }
  });

  socket.on('connect_error', (err) => {
    // Update auth token on next reconnection attempt
    const latestToken = getCurrentToken();
    if (latestToken) {
      socket.auth = { token: latestToken };
    }
    const msg = String(err?.message || '').toLowerCase();
    const isAuthError =
      msg.includes('auth') ||
      msg.includes('token') ||
      msg.includes('jwt') ||
      msg.includes('unauthorized');
    if (!isAuthError) {
      hadDisconnectOrError = true;
      markServerDown();
    }
  });

  return socket;
};

/**
 * Re-authenticates or reconnects the singleton socket when token/workspace changes.
 */
export const reconnectSocket = () => {
  const s = getSocket();
  const token = getCurrentToken();
  if (!token) return;
  s.auth = { token };
  if (!s.connected) {
    s.connect();
  } else {
    const orgId = typeof window !== 'undefined' ? localStorage.getItem('organizationId') : null;
    if (orgId) {
      s.emit('join_org', orgId);
    }
  }
};

/**
 * Disconnects and destroys the singleton socket instance.
 * Call this on logout.
 */
export const destroySocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

export default getSocket;
