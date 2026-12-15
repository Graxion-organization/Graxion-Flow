const mongoose = require('mongoose');
const AdminActivity = require('../models/AdminActivity');
const User = require('../models/User');
const crypto = require('crypto');
const logger = require('./logger');

/**
 * Logs an administrative action to the AdminActivity database.
 * If the current admin user is missing an adminAccessKey, it dynamically generates one.
 */
const logAdminActivity = async (req, action, details) => {
  try {
    if (!req.user || !['admin', 'superadmin'].includes(req.user.role)) return;

    const rawAdminId = req.user._id ? String(req.user._id) : 'graxion-proxy-admin';
    const isValidObjectId =
      mongoose.Types.ObjectId.isValid(rawAdminId) && /^[0-9a-fA-F]{24}$/.test(rawAdminId);

    // Self-healing: if an admin user somehow has no adminAccessKey, generate and assign it
    if (!req.user.adminAccessKey) {
      if (isValidObjectId) {
        req.user.adminAccessKey = `ADM-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        await User.updateOne(
          { _id: req.user._id },
          { $set: { adminAccessKey: req.user.adminAccessKey } }
        );
      } else {
        req.user.adminAccessKey = 'ADM-PROXY-ADMIN';
      }
    }

    await AdminActivity.create({
      adminId: req.user._id || 'graxion-proxy-admin',
      adminEmail: req.user.email || (rawAdminId === 'graxion-proxy-admin' ? 'proxy-admin@graxion.in' : 'admin@graxion.in'),
      adminAccessKey: req.user.adminAccessKey || 'ADM-PROXY-ADMIN',
      action,
      details,
      ipAddress: req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown',
      userAgent: req.headers?.['user-agent'] || 'unknown'
    });
  } catch (err) {
    logger.error('Error logging admin activity:', err);
  }
};

module.exports = { logAdminActivity };
