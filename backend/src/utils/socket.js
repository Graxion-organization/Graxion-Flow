const socketIO = require('socket.io');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const logger = require('./logger');

let io;

const { createAdapter } = require('@socket.io/redis-adapter');
const Redis = require('ioredis');

const hasValidBotSecret = (provided) => {
  const expected = process.env.SOCKET_BOT_SECRET;
  if (!provided || !expected || typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const cleanProvided = provided.trim();
  const cleanExpected = expected.trim();
  if (!cleanProvided || cleanExpected.length < 24) return false;
  const bufA = Buffer.from(cleanProvided, 'utf8');
  const bufB = Buffer.from(cleanExpected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const initSocket = (server) => {
  io = socketIO(server, {
    cors: {
      origin: (origin, callback) => {
        callback(null, origin || '*');
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // High-Performance Socket Adapter (Native In-Memory by default for zero-latency instant inbox updates)
  try {
    const { redis, isRedisReady, redisConfig } = require('../config/redis');
    const enableRedisCluster = process.env.ENABLE_REDIS_SOCKET_ADAPTER === 'true';

    if (enableRedisCluster && isRedisReady() && typeof redis.duplicate === 'function') {
      const pubClient = redis.duplicate({ enableOfflineQueue: false });
      const subClient = redis.duplicate({ enableOfflineQueue: false });

      pubClient.on('error', (err) => logger.warn(`[Socket Redis] PubClient Error: ${err.message}`));
      subClient.on('error', (err) => logger.warn(`[Socket Redis] SubClient Error: ${err.message}`));

      io.adapter(createAdapter(pubClient, subClient));
      logger.info(`🔌 [Socket] Redis Adapter attached for cluster mode (${redisConfig?.host})`);
    } else {
      logger.info('⚡ [Socket] Using high-performance native in-memory adapter (Instant inbox updates)');
    }
  } catch (err) {
    logger.warn('[Socket] Redis Adapter skipped, running native in-memory:', err.message);
  }

  io.use(async (socket, next) => {
    try {
      // Bot Authentication using dedicated SOCKET_BOT_SECRET (never JWT_SECRET)
      if (hasValidBotSecret(socket.handshake.auth?.botSecret)) {
        socket.userId = 'zoom-bot';
        socket.userRole = 'admin';
        return next();
      }

      // Extract token from auth object, query, or exact 'token' cookie
      const cookieHeader = socket.handshake.headers?.cookie || '';
      const cookieMatch = cookieHeader.match(/(?:^|;\s*)token=([^;]+)/);
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.query?.token ||
        (cookieMatch ? decodeURIComponent(cookieMatch[1]) : null);

      if (!token) {
        return next(new Error('Authentication error'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      const User = require('../models/User');
      const user = await User.findById(decoded.id);

      if (!user) return next(new Error('User not found'));

      socket.userId = decoded.id.toString();
      socket.userRole = user.role;
      socket.orgId = user.organization ? user.organization.toString() : null;
      next();
    } catch (err) {
      logger.warn(`[Socket Auth] Socket authentication failed: ${err.message}`, {
        service: 'socket',
        provider: 'internal',
        stage: 'socket_auth'
      });
      next(new Error('Authentication error'));
    }
  });

  io.on('connection', (socket) => {
    logger.info(`Socket connected: ${socket.id} for User: ${socket.userId} (${socket.userRole})`);

    // Join a room for the specific user so we can emit to all their devices
    socket.join(`user_${socket.userId}`);

    // Join organization room if available
    if (socket.orgId) {
      socket.join(`org_${socket.orgId}`);
      logger.info(`User ${socket.userId} joined org_${socket.orgId}`);
    }

    // Dynamic join organization room from frontend
    socket.on('join_org', (orgId) => {
      if (orgId) {
        const cleanOrg = (orgId._id || orgId).toString();
        socket.join(`org_${cleanOrg}`);
        logger.info(`Socket ${socket.id} explicitly joined org_${cleanOrg}`);
      }
    });

    // If admin, join the admin room
    if (socket.userRole === 'admin' || socket.userRole === 'superadmin') {
      socket.join('admin_room');
      logger.info(`Admin joined admin_room: ${socket.userId}`);
    }

    socket.on('error', (err) => {
      logger.error(`Socket error for user ${socket.userId}: ${err.message}`, {
        service: 'socket',
        provider: 'internal',
        userId: socket.userId,
        workspaceId: socket.orgId,
        stage: 'socket_runtime'
      });
    });

    socket.on('disconnect', () => {
      logger.info(`Socket disconnected: ${socket.id}`);
    });

    // Handle joining specific class rooms for audio streaming
    socket.on('join_class', (classId) => {
      socket.join(`class_${classId}`);
      logger.info(`Socket ${socket.id} joined class_${classId}`);
    });
  });

  return io;
};

const getIO = () => {
  if (!io) {
    throw new Error('Socket.io not initialized!');
  }
  return io;
};

// Emits an event to a specific user's room and organization room (deduplicated across rooms)
const emitToUser = (userId, event, data, orgId = null) => {
  if (io) {
    const rooms = [];
    const cleanUserId = userId ? (userId._id || userId).toString() : null;
    if (cleanUserId) {
      rooms.push(`user_${cleanUserId}`);
    }
    const cleanOrgId = orgId ? (orgId._id || orgId).toString() : null;
    if (cleanOrgId) {
      rooms.push(`org_${cleanOrgId}`);
    }
    rooms.push('admin_room');

    io.to(rooms).emit(event, data);
  }
};

// Emits a structured notification to a specific user and organization (deduplicated across rooms)
const emitNotification = (userId, { type, title, message, conversationId, platform }, orgId = null) => {
  if (io) {
    const rooms = [];
    const cleanUserId = userId ? (userId._id || userId).toString() : null;
    const cleanOrgId = orgId ? (orgId._id || orgId).toString() : null;
    if (cleanUserId) rooms.push(`user_${cleanUserId}`);
    if (cleanOrgId) rooms.push(`org_${cleanOrgId}`);

    if (rooms.length > 0) {
      const payload = {
        id: Date.now().toString(),
        type, // 'new_message' | 'human_handoff' | 'system'
        title,
        message,
        conversationId: conversationId?.toString() || null,
        platform: platform || null,
        timestamp: new Date().toISOString(),
        read: false,
      };
      io.to(rooms).emit('new_notification', payload);
    }
  }
};

const closeSocket = () =>
  new Promise((resolve) => {
    if (!io) return resolve();
    try {
      io.close(() => {
        io = null;
        resolve();
      });
    } catch (_) {
      io = null;
      resolve();
    }
  });

module.exports = {
  initSocket,
  getIO,
  closeSocket,
  emitToUser,
  emitNotification,
};
