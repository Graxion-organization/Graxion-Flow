const User = require('../models/User');
const { permanentlyDeleteUserCascade } = require('./userCascadeDeleteService');
const logger = require('../utils/logger');

/**
 * Permanently delete a user and all their associated data
 */
const permanentlyDeleteUser = async (userId) => {
  try {
    const user = await User.findById(userId);
    if (!user) {
      logger.warn(`Permanent deletion skipped; user not found: ${userId}`);
      return false;
    }

    await permanentlyDeleteUserCascade(user);
    return true;
  } catch (err) {
    logger.error(`Error deleting user ${userId}:`, err);
    throw err;
  }
};

/**
 * Check for users whose deletion request is older than 30 days
 */
const processPendingDeletions = async () => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    
    const usersToDelete = await User.find({
      isDeletionPending: true,
      deletionRequestedAt: { $lte: thirtyDaysAgo }
    });

    if (usersToDelete.length === 0) {
      return;
    }

    logger.info(`Found ${usersToDelete.length} users to permanently delete.`);

    for (const user of usersToDelete) {
      await permanentlyDeleteUser(user._id);
    }
  } catch (err) {
    logger.error('Error processing pending deletions:', err);
  }
};

/**
 * Initialize the deletion scheduler
 */
const startDeletionScheduler = () => {
  // Run once on startup
  processPendingDeletions();

  // Run every 24 hours
  setInterval(processPendingDeletions, 24 * 60 * 60 * 1000);
  
  logger.info('Data deletion scheduler started.');
};

module.exports = {
  startDeletionScheduler,
  permanentlyDeleteUser
};
