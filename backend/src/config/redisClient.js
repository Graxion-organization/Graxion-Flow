const { redis, isRedisStub, isRedisReady } = require('./redis');

// Unified adapter: reuses the single shared ioredis connection from ./redis
// so fraud detection, flow engine, idempotency, and queues never open duplicate Redis sockets.
const redisClient = {
  get isReady() {
    return isRedisReady();
  },
  get isOpen() {
    return !isRedisStub && Boolean(redis && redis.status !== 'end' && redis.status !== 'close');
  },
  on: (...args) => redis.on(...args),
  once: (...args) => redis.once(...args),
  connect: () => Promise.resolve(),
  get: (key) => redis.get(key),
  set: (key, value, options) => {
    if (options && typeof options === 'object' && options.EX) {
      return redis.set(key, value, 'EX', options.EX);
    }
    return redis.set(key, value);
  },
  setEx: (key, seconds, value) => redis.set(key, value, 'EX', seconds),
  del: (key) => redis.del(key),
  sMembers: (key) => (typeof redis.smembers === 'function' ? redis.smembers(key) : Promise.resolve([])),
  sAdd: (key, member) => (typeof redis.sadd === 'function' ? redis.sadd(key, member) : Promise.resolve(0)),
  expire: (key, seconds) => (typeof redis.expire === 'function' ? redis.expire(key, seconds) : Promise.resolve(1)),
  incr: (key) => (typeof redis.incr === 'function' ? redis.incr(key) : Promise.resolve(0)),
  keys: (pattern) => (typeof redis.keys === 'function' ? redis.keys(pattern) : Promise.resolve([])),
  ping: () => redis.ping(),
  eval: (...args) => redis.eval(...args),
  quit: () => (typeof redis.quit === 'function' ? redis.quit() : Promise.resolve()),
  disconnect: () => (typeof redis.disconnect === 'function' ? redis.disconnect() : undefined),
};

module.exports = redisClient;
