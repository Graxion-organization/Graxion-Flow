const mongoose = require('mongoose');
const logger = require('../utils/logger');
const seedPlans = require('../utils/planSeeder');

let connectPromise = null;
let listenersAttached = false;
let plansSeeded = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error:', err);
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected. Attempting reconnect...');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB reconnected.');
  });
};

const connectDB = async () => {
  // Reuse the already open pooled connection across requests/imports
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  // Share one in-flight connection attempt so concurrent calls never open duplicates
  if (connectPromise) {
    return connectPromise;
  }

  attachConnectionListeners();

  const maxPoolSize = Math.max(1, Number(process.env.MONGO_MAX_POOL_SIZE) || 50);
  const minPoolSize = Math.min(
    maxPoolSize,
    Math.max(0, Number(process.env.MONGO_MIN_POOL_SIZE) || 5)
  );

  connectPromise = (async () => {
    try {
      const conn = await mongoose.connect(process.env.MONGODB_URI, {
        maxPoolSize,
        minPoolSize,
        maxIdleTimeMS: 60000,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        waitQueueTimeoutMS: 5000,
        heartbeatFrequencyMS: 10000,
        retryWrites: true,
        autoIndex: process.env.NODE_ENV !== 'production',
      });

      logger.info(`MongoDB Connected: ${conn.connection.host} (pool ${minPoolSize}-${maxPoolSize})`);

      if (!plansSeeded) {
        await seedPlans();
        plansSeeded = true;
      }

      return conn.connection;
    } catch (error) {
      connectPromise = null;
      logger.error('MongoDB connection failed:', error.message);
      process.exit(1);
    }
  })();

  return connectPromise;
};

module.exports = connectDB;
