// Lightweight bounded in-memory TTL cache with in-flight promise deduplication.
// Prevents repeated MongoDB round-trips during burst dashboard loads without
// requiring Redis or adding external dependencies.

const MAX_ENTRIES = 1000;
const store = new Map();
const inFlight = new Map();

const pruneIfNeeded = () => {
  if (store.size < MAX_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(key);
    }
  }
  while (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
};

const get = (key) => {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
};

const set = (key, value, ttlMs = 15000) => {
  pruneIfNeeded();
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
};

const getOrLoad = async (key, ttlMs, loader, shouldCache = (val) => val !== undefined) => {
  const cached = get(key);
  if (cached !== undefined) {
    return cached;
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(loader)
    .then((result) => {
      if (shouldCache(result)) {
        set(key, result, ttlMs);
      }
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
};

const del = (key) => {
  store.delete(key);
};

const deletePrefix = (prefix) => {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
};

const clear = () => {
  store.clear();
  inFlight.clear();
};

module.exports = {
  get,
  set,
  getOrLoad,
  del,
  deletePrefix,
  clear,
};
