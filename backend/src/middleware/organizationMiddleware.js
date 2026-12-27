const Organization = require('../models/Organization');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const requestCache = require('../utils/requestCache');

const ORG_CACHE_PREFIX = 'org_member:';
const ORG_CACHE_TTL_MS = 15000;

const clonePlain = (doc) => (doc ? JSON.parse(JSON.stringify(doc)) : null);

const loadOrgForUser = async (userId, organizationId) => {
  const uid = String(userId);
  const oid = organizationId ? String(organizationId) : 'any';
  const cacheKey = `${ORG_CACHE_PREFIX}${uid}:${oid}`;

  const plain = await requestCache.getOrLoad(
    cacheKey,
    ORG_CACHE_TTL_MS,
    async () => {
      if (organizationId) {
        const doc = await Organization.findOne({
          _id: organizationId,
          'members.user': userId,
          isActive: true,
        }).lean();
        return clonePlain(doc);
      }
      const doc = await Organization.findOne({
        'members.user': userId,
        isActive: true,
      }).lean();
      return clonePlain(doc);
    },
    (doc) => Boolean(doc)
  );

  return plain ? Organization.hydrate(clonePlain(plain)) : null;
};

exports.invalidateOrgCache = (orgId) => {
  if (!orgId) {
    requestCache.deletePrefix(ORG_CACHE_PREFIX);
    return;
  }
  requestCache.deletePrefix(ORG_CACHE_PREFIX);
};

exports.injectOrganization = async (req, res, next) => {
  try {
    if (!req.user) return next();

    // Priority 1: explicit header from frontend
    const headerOrgId = req.headers['x-organization-id'];
    let organizationId = headerOrgId;

    // Priority 2: user's saved current organization from DB
    if (!organizationId && req.user.currentOrganization) {
      organizationId = req.user.currentOrganization;
    }

    // Priority 3: fallback — find any org user belongs to
    if (!organizationId) {
      const org = await loadOrgForUser(req.user._id, null);
      if (org) {
        req.organization = org;
        User.findByIdAndUpdate(req.user._id, { currentOrganization: org._id }).exec();
      }
      return next();
    }

    const org = await loadOrgForUser(req.user._id, organizationId);
    if (org) {
      req.organization = org;
    } else {
      // Header org not found OR saved org invalid — find any valid org as fallback
      // This handles stale localStorage values gracefully (no 404!)
      const fallbackOrg = await loadOrgForUser(req.user._id, null);
      if (fallbackOrg) {
        req.organization = fallbackOrg;
        User.findByIdAndUpdate(req.user._id, { currentOrganization: fallbackOrg._id }).exec();
      }
    }

    next();
  } catch (err) {
    next(err);
  }
};

exports.requireOrganization = (req, res, next) => {
  if (!req.organization) {
    return next(new AppError('Please select or create an organization to continue.', 400));
  }
  next();
};
