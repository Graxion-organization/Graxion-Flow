const Redis = require('ioredis');
const logger = require('../utils/logger');

// Retrieve and sanitize Redis URL (handles accidental quotes, redis-cli prefixes, trailing punctuation, etc.)
let rawUrl = (process.env.REDIS_URL || '').trim();

if (rawUrl) {
  if (rawUrl.startsWith('REDIS_URL=')) rawUrl = rawUrl.replace(/^REDIS_URL=/, '').trim();
  rawUrl = rawUrl.replace(/^['"]|['"]$/g, '').trim();

  // If user pasted a redis-cli command from dashboard, extract just the URL
  if (rawUrl.includes('-u ')) {
    const parts = rawUrl.split('-u ');
    rawUrl = parts[parts.length - 1].trim().split(' ')[0];
  } else if (rawUrl.includes('rediss://')) {
    rawUrl = 'rediss://' + rawUrl.split('rediss://')[1].split(' ')[0];
  } else if (rawUrl.includes('redis://')) {
    const matches = rawUrl.match(/(rediss?:\/\/[a-zA-Z0-9_\-.:@]+)/g);
    if (matches && matches.length > 0) {
      rawUrl = matches[matches.length - 1];
    }
  }

  // Strip trailing punctuation like . , ;
  rawUrl = rawUrl.replace(/[.,;]+$/, '').trim();

  // If Upstash, ensure rediss:// protocol
  if (rawUrl.includes('upstash') && rawUrl.startsWith('redis://')) {
    rawUrl = rawUrl.replace(/^redis:\/\//, 'rediss://');
  }
}

// Validate URL format gracefully
let isValidUrl = false;
let urlObj = null;
try {
  if (rawUrl) {
    urlObj = new URL(rawUrl);
    isValidUrl = true;
  }
} catch (e) {
  logger.error('Provided REDIS_URL is malformed', {
    service: 'redis',
    provider: 'redis',
    errorCode: 'MALFORMED_REDIS_URL',
    stage: 'redis_init',
  });
}

let redis;
let redisConfig;
let isRedisStub = false;

const baseOptions = {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  connectTimeout: 10000,
  keepAlive: 30000,
  retryStrategy(times) {
    if (times > 50) {
      logger.warn('Redis reconnection retries exhausted. Pausing retry.');
      return false;
    }
    return Math.min(times * 300, 3000);
  }
};

try {
  if (isValidUrl && urlObj) {
    const isTls = rawUrl.startsWith('rediss://') || rawUrl.includes('upstash') || process.env.REDIS_TLS === 'true';
    redisConfig = {
      ...baseOptions,
      host: urlObj.hostname,
      port: parseInt(urlObj.port, 10) || (isTls ? 6380 : 6379),
      username: urlObj.username ? decodeURIComponent(urlObj.username) : undefined,
      password: urlObj.password ? decodeURIComponent(urlObj.password) : undefined,
    };

    if (urlObj.pathname && urlObj.pathname.length > 1) {
      const dbIndex = parseInt(urlObj.pathname.slice(1), 10);
      if (!isNaN(dbIndex)) redisConfig.db = dbIndex;
    }

    if (isTls) {
      redisConfig.tls = { rejectUnauthorized: false };
    }

    redis = new Redis(rawUrl, redisConfig);
  } else if (process.env.REDIS_HOST) {
    redisConfig = {
      ...baseOptions,
      host: process.env.REDIS_HOST,
      port: parseInt(process.env.REDIS_PORT, 10) || 6379,
      password: process.env.REDIS_PASSWORD || undefined,
    };
    if (process.env.REDIS_TLS === 'true' || process.env.REDIS_HOST.includes('upstash')) {
      redisConfig.tls = { rejectUnauthorized: false };
    }
    redis = new Redis(redisConfig);
  } else {
    // In production without Redis configured, use safe stub
    isRedisStub = true;
    class RedisStub {
      constructor() { this.status = 'stub'; }
      on() { return this; }
      once() { return this; }
      emit() { return true; }
      duplicate() { return this; }
      async get() { return null; }
      async set() { return 'OK'; }
      async setex() { return 'OK'; }
      async del() { return 1; }
      async smembers() { return []; }
      async sadd() { return 0; }
      async expire() { return 1; }
      async incr() { return 0; }
      async keys() { return []; }
      async ping() { return 'PONG'; }
      async eval() { return 1; }
      quit() { return Promise.resolve(); }
      disconnect() {}
    }
    redis = new RedisStub();
    redisConfig = { ...baseOptions };
  }
} catch (initErr) {
  logger.error('Failed to instantiate Redis client synchronously:', initErr.message);
  isRedisStub = true;
  class RedisStub {
    constructor() { this.status = 'stub'; }
    on() { return this; }
    once() { return this; }
    emit() { return true; }
    duplicate() { return this; }
    async get() { return null; }
    async set() { return 'OK'; }
    async setex() { return 'OK'; }
      async del() { return 1; }
      async smembers() { return []; }
      async sadd() { return 0; }
      async expire() { return 1; }
      async incr() { return 0; }
      async keys() { return []; }
      async ping() { return 'PONG'; }
      async eval() { return 1; }
      quit() { return Promise.resolve(); }
      disconnect() {}
    }
  redis = new RedisStub();
  redisConfig = { ...baseOptions };
}

let redisConnectedLogged = false;
let redisErrorLogged = false;

redis.on('connect', () => {
  if (!redisConnectedLogged) {
    logger.info(`✅ Successfully connected to Redis (${redisConfig?.host || 'cluster'}:${redisConfig?.port || ''})`);
    redisConnectedLogged = true;
    redisErrorLogged = false;
  }
});

redis.on('error', (err) => {
  if (!redisErrorLogged) {
    logger.error('❌ Redis Connection Error:', err.message || err);
    redisErrorLogged = true;
  }
});

const isRedisReady = () => {
  return !isRedisStub && redis && redis.status === 'ready';
};

module.exports = {
  redis,
  redisConfig,
  redisUrl: rawUrl,
  isRedisStub,
  isRedisReady
};
