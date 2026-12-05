const Organization = require('../models/Organization');
const User = require('../models/User');
const logger = require('./logger');

/**
 * Resolve the organization that owns a user.
 *
 * Multi-tenancy moved the user -> organization relationship from a
 * `User.organization` field into `Organization.members` + `User.currentOrganization`.
 * Legacy WhatsApp accounts were created before that change and can still point
 * at a missing/undefined organization, which made every inbound webhook drop
 * the customer message ("inbox empty") and made replies impossible.
 */
async function resolveUserOrganization(userId) {
  if (!userId) return null;

  try {
    const org = await Organization.findOne({
      $or: [{ owner: userId }, { 'members.user': userId }],
      isActive: true,
    })
      .sort({ createdAt: 1 })
      .select('_id')
      .lean();
    if (org?._id) return org._id;
  } catch (err) {
    logger.warn(`[ORG_RESOLVE] Organization lookup by membership failed: ${err.message}`);
  }

  try {
    const user = await User.findById(userId).select('currentOrganization').lean();
    if (user?.currentOrganization) return user.currentOrganization;
  } catch (err) {
    logger.warn(`[ORG_RESOLVE] User lookup failed: ${err.message}`);
  }

  return null;
}

/**
 * Ensure a WhatsApp account has a valid organization. Returns the resolved
 * organization id (or null) and persists the fix when possible.
 */
async function ensureAccountOrganization(account) {
  if (!account) return null;

  if (account.organization) {
    try {
      const existing = await Organization.findById(account.organization).select('_id isActive').lean();
      if (existing && existing.isActive !== false) {
        return account.organization;
      }
    } catch (_) {
      // Fall through to re-resolve.
    }
  }

  const resolved = await resolveUserOrganization(account.user);
  if (!resolved) return null;

  account.organization = resolved;
  try {
    const WhatsappAccount = require('../models/WhatsappAccount');
    await WhatsappAccount.updateOne(
      { _id: account._id },
      { $set: { organization: resolved } }
    );
  } catch (err) {
    logger.warn(`[ORG_RESOLVE] Could not backfill organization on account ${account._id}: ${err.message}`);
  }

  return resolved;
}

module.exports = { resolveUserOrganization, ensureAccountOrganization };
