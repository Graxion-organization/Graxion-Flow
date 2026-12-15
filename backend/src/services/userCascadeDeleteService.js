const logger = require('../utils/logger');
const CloudinaryService = require('./cloudinaryService');

const User = require('../models/User');
const Organization = require('../models/Organization');
const WhatsappAccount = require('../models/WhatsappAccount');
const TelegramAccount = require('../models/TelegramAccount');
const InstagramAccount = require('../models/InstagramAccount');
const FacebookAccount = require('../models/FacebookAccount');
const LinkedInAccount = require('../models/LinkedInAccount');
const YoutubeAccount = require('../models/YoutubeAccount');
const YoutubeAutomation = require('../models/YoutubeAutomation');
const InstagramActionLog = require('../models/InstagramActionLog');
const InstagramWebhookEvent = require('../models/InstagramWebhookEvent');
const Integration = require('../models/Integration');
const PostAIToggle = require('../models/PostAIToggle');
const PostAutomation = require('../models/PostAutomation');
const CommentDmLog = require('../models/CommentDmLog');
const WebhookSubscription = require('../models/WebhookSubscription');
const WebhookDelivery = require('../models/WebhookDelivery');
const Agent = require('../models/Agent');
const AgentMemory = require('../models/AgentMemory');
const GlobalKnowledgeBase = require('../models/GlobalKnowledgeBase');
const Flow = require('../models/Flow');
const KeywordTrigger = require('../models/KeywordTrigger');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const Contact = require('../models/Contact');
const ContactGroup = require('../models/ContactGroup');
const ContactMessage = require('../models/ContactMessage');
const OptOut = require('../models/OptOut');
const Template = require('../models/Template');
const Broadcast = require('../models/Broadcast');
const BroadcastMessage = require('../models/BroadcastMessage');
const Campaign = require('../models/Campaign');
const Deal = require('../models/Deal');
const Meeting = require('../models/Meeting');
const SocialPostJob = require('../models/SocialPostJob');
const MarketingCampaign = require('../models/MarketingCampaign');
const Notification = require('../models/Notification');
const PartnerCommission = require('../models/PartnerCommission');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const CreditTransaction = require('../models/CreditTransaction');
const ApiUsageLog = require('../models/ApiUsageLog');
const RateLimitConfig = require('../models/RateLimitConfig');
const FraudEvent = require('../models/FraudEvent');
const EmailOtpVerification = require('../models/EmailOtpVerification');
const AdminSignupRequest = require('../models/AdminSignupRequest');
const AuditLog = require('../models/AuditLog');
const DeveloperAuditLog = require('../models/DeveloperAuditLog');
const DeveloperServiceClient = require('../models/DeveloperServiceClient');
const SystemErrorLog = require('../models/SystemErrorLog');
const StudentMemory = require('../models/StudentMemory');
const Batch = require('../models/Batch');
const ClassSummary = require('../models/ClassSummary');

const ROLE_TRANSFER_PRIORITY = {
  owner: 0,
  admin: 1,
  editor: 2,
  viewer: 3,
};

function buildUserOrOrgFilter(userId, solelyOwnedOrgIds, userField = 'user', orgField = 'organization') {
  const clauses = [];
  if (userField) {
    clauses.push({ [userField]: userId });
  }
  if (orgField && solelyOwnedOrgIds.length > 0) {
    clauses.push({ [orgField]: { $in: solelyOwnedOrgIds } });
  }
  if (clauses.length === 0) return null;
  return clauses.length === 1 ? clauses[0] : { $or: clauses };
}

function collectCloudinaryAsset(assetMap, urlOrPublicId, explicitResourceType) {
  if (!urlOrPublicId || typeof urlOrPublicId !== 'string') return;
  const trimmed = urlOrPublicId.trim();
  if (!trimmed) return;

  if (trimmed.includes('res.cloudinary.com')) {
    const extracted = CloudinaryService.extractAssetFromUrl(trimmed);
    if (extracted && extracted.publicId) {
      const resourceType = explicitResourceType || extracted.resourceType || 'image';
      assetMap.set(`${resourceType}:${extracted.publicId}`, {
        publicId: extracted.publicId,
        resourceType,
      });
    }
    return;
  }

  // Only accept explicit non-URL publicId when caller explicitly passes a known publicId field
  if (explicitResourceType && !/^https?:\/\//i.test(trimmed)) {
    assetMap.set(`${explicitResourceType}:${trimmed}`, {
      publicId: trimmed,
      resourceType: explicitResourceType,
    });
  }
}

async function safeDeleteMany(Model, filter, label = '') {
  if (!Model || !filter) return 0;
  try {
    const result = await Model.deleteMany(filter);
    return result?.deletedCount || 0;
  } catch (err) {
    logger.warn(`[CascadeDelete] Secondary deleteMany failed${label ? ` (${label})` : ''}: ${err.message}`);
    return 0;
  }
}

async function safeUpdateMany(Model, filter, update, label = '') {
  if (!Model || !filter) return 0;
  try {
    const result = await Model.updateMany(filter, update);
    return result?.modifiedCount || 0;
  } catch (err) {
    logger.warn(`[CascadeDelete] Secondary updateMany failed${label ? ` (${label})` : ''}: ${err.message}`);
    return 0;
  }
}

/**
 * Resolve organization ownership:
 * - Solely owned orgs (owner === userId and no other distinct members) will be cascade-deleted.
 * - Shared orgs have userId removed from members; if userId was the owner, ownership transfers to
 *   the highest-privilege remaining member so shared workspaces remain intact.
 */
async function resolveUserOrganizations(userId) {
  const userIdStr = String(userId);
  const orgs = await Organization.find({
    $or: [{ owner: userId }, { 'members.user': userId }],
  }).select('_id owner members');

  const solelyOwnedOrgIds = [];
  let sharedOrganizationsUpdated = 0;

  for (const org of orgs) {
    const isOwner = String(org.owner) === userIdStr;
    const otherMembers = (org.members || []).filter(
      (member) => member && member.user && String(member.user) !== userIdStr
    );

    if (isOwner && otherMembers.length === 0) {
      solelyOwnedOrgIds.push(org._id);
      continue;
    }

    // Shared organization: remove user from members and transfer ownership if needed
    const remainingMembers = otherMembers.map((m) => ({
      user: m.user,
      role: m.role || 'viewer',
    }));

    const updatePayload = {
      $set: {
        members: remainingMembers,
      },
    };

    if (isOwner && remainingMembers.length > 0) {
      const sorted = [...remainingMembers].sort(
        (a, b) =>
          (ROLE_TRANSFER_PRIORITY[a.role] ?? 99) - (ROLE_TRANSFER_PRIORITY[b.role] ?? 99)
      );
      const newOwnerId = sorted[0].user;
      updatePayload.$set.owner = newOwnerId;
      updatePayload.$set.members = remainingMembers.map((m) =>
        String(m.user) === String(newOwnerId) ? { ...m, role: 'owner' } : m
      );
    }

    await Organization.updateOne({ _id: org._id }, updatePayload);
    sharedOrganizationsUpdated += 1;
  }

  return { solelyOwnedOrgIds, sharedOrganizationsUpdated };
}

/**
 * Clean up Cloudinary assets safely without blocking or throwing on failure.
 */
async function cleanupCloudinaryAssets(assetMap) {
  const summary = {
    attempted: assetMap.size,
    deleted: 0,
    failed: 0,
    skipped: false,
  };

  if (assetMap.size === 0) {
    return summary;
  }

  if (!CloudinaryService.isConfigured()) {
    summary.skipped = true;
    return summary;
  }

  for (const { publicId, resourceType } of assetMap.values()) {
    try {
      await CloudinaryService.delete(publicId, { resource_type: resourceType });
      summary.deleted += 1;
    } catch (err) {
      summary.failed += 1;
      logger.warn(
        `[CascadeDelete] Failed to remove Cloudinary asset ${publicId} (${resourceType}): ${err.message}`
      );
    }
  }

  return summary;
}

/**
 * Permanently delete a user and ALL connected system data across collections.
 *
 * @param {Object} targetUser - Mongoose User document or plain object with _id and email
 * @returns {Promise<{ deletedUserId: string, deletedEmail: string, deletedCounts: Object }>}
 */
async function permanentlyDeleteUserCascade(targetUser) {
  const userId = targetUser._id;
  const userIdStr = String(userId);
  const normalizedEmail = targetUser.email ? String(targetUser.email).trim().toLowerCase() : '';

  logger.info(`[CascadeDelete] Starting permanent cascade deletion for user ${userIdStr} (${normalizedEmail})`);

  // 1. Classify solely-owned vs shared organizations
  const { solelyOwnedOrgIds, sharedOrganizationsUpdated } = await resolveUserOrganizations(userId);

  // 2. Collect dependent IDs and Cloudinary media URLs before deleting documents
  const assetMap = new Map();
  collectCloudinaryAsset(assetMap, targetUser.avatar);

  const igFilter = buildUserOrOrgFilter(userId, solelyOwnedOrgIds);
  const agentFilter = buildUserOrOrgFilter(userId, solelyOwnedOrgIds);
  const conversationFilter = buildUserOrOrgFilter(userId, solelyOwnedOrgIds);
  const socialJobFilter = buildUserOrOrgFilter(userId, solelyOwnedOrgIds);
  const marketingFilter = buildUserOrOrgFilter(userId, solelyOwnedOrgIds);
  const meetingFilter = buildUserOrOrgFilter(userId, solelyOwnedOrgIds);
  const broadcastFilter = solelyOwnedOrgIds.length > 0 ? { organization: { $in: solelyOwnedOrgIds } } : null;

  const [
    instagramAccounts,
    agents,
    conversations,
    socialJobs,
    marketingCampaigns,
    meetings,
    broadcasts,
  ] = await Promise.all([
    InstagramAccount.find(igFilter).select('_id'),
    Agent.find(agentFilter).select('_id avatar'),
    Conversation.find(conversationFilter).select('_id'),
    SocialPostJob.find(socialJobFilter).select('masterContent.mediaUrls executions.formattedContent.mediaUrls'),
    MarketingCampaign.find(marketingFilter).select('mediaUrl'),
    Meeting.find(meetingFilter).select('audioUrl videoUrl'),
    broadcastFilter ? Broadcast.find(broadcastFilter).select('_id') : Promise.resolve([]),
  ]);

  const deletedInstagramAccountIds = instagramAccounts.map((doc) => doc._id);
  const deletedAgentIds = agents.map((doc) => doc._id);
  const deletedConversationIds = conversations.map((doc) => doc._id);
  const deletedBroadcastIds = broadcasts.map((doc) => doc._id);

  for (const agent of agents) {
    collectCloudinaryAsset(assetMap, agent.avatar);
  }

  for (const job of socialJobs) {
    if (Array.isArray(job.masterContent?.mediaUrls)) {
      for (const url of job.masterContent.mediaUrls) {
        collectCloudinaryAsset(assetMap, url);
      }
    }
    if (Array.isArray(job.executions)) {
      for (const exec of job.executions) {
        if (Array.isArray(exec.formattedContent?.mediaUrls)) {
          for (const url of exec.formattedContent.mediaUrls) {
            collectCloudinaryAsset(assetMap, url);
          }
        }
      }
    }
  }

  for (const campaign of marketingCampaigns) {
    collectCloudinaryAsset(assetMap, campaign.mediaUrl);
  }

  for (const meeting of meetings) {
    collectCloudinaryAsset(assetMap, meeting.audioUrl);
    collectCloudinaryAsset(assetMap, meeting.videoUrl);
  }

  // Collect media URLs from KeywordTriggers and Messages to be deleted
  const keywordOrClauses = [];
  if (solelyOwnedOrgIds.length > 0) {
    keywordOrClauses.push({ organization: { $in: solelyOwnedOrgIds } });
  }
  if (deletedAgentIds.length > 0) {
    keywordOrClauses.push({ agent: { $in: deletedAgentIds } });
  }
  const keywordFilter =
    keywordOrClauses.length === 1
      ? keywordOrClauses[0]
      : keywordOrClauses.length > 1
        ? { $or: keywordOrClauses }
        : null;

  const [keywordTriggers, messagesWithMedia] = await Promise.all([
    keywordFilter ? KeywordTrigger.find(keywordFilter).select('mediaUrl') : Promise.resolve([]),
    deletedConversationIds.length > 0
      ? Message.find({
          conversationId: { $in: deletedConversationIds },
          media: { $exists: true, $ne: null },
        }).select('media')
      : Promise.resolve([]),
  ]);

  for (const trigger of keywordTriggers) {
    collectCloudinaryAsset(assetMap, trigger.mediaUrl);
  }

  for (const msg of messagesWithMedia) {
    if (msg.media && typeof msg.media === 'object') {
      collectCloudinaryAsset(assetMap, msg.media.url);
      if (msg.media.publicId) {
        collectCloudinaryAsset(assetMap, msg.media.publicId, msg.media.resourceType || 'image');
      }
      if (msg.media.cloudinaryId) {
        collectCloudinaryAsset(assetMap, msg.media.cloudinaryId, msg.media.resourceType || 'image');
      }
    } else if (typeof msg.media === 'string') {
      collectCloudinaryAsset(assetMap, msg.media);
    }
  }

  // 3. Delete Cloudinary assets safely (never blocks DB deletion)
  const cloudinarySummary = await cleanupCloudinaryAssets(assetMap);

  // 4. Build composite filters for dependent collections
  const orgOnlyFilter = solelyOwnedOrgIds.length > 0 ? { organization: { $in: solelyOwnedOrgIds } } : null;

  const igWebhookClauses = [];
  if (solelyOwnedOrgIds.length > 0) {
    igWebhookClauses.push({ organizationId: { $in: solelyOwnedOrgIds } });
  }
  if (deletedInstagramAccountIds.length > 0) {
    igWebhookClauses.push({ instagramAccountId: { $in: deletedInstagramAccountIds } });
  }
  const igWebhookFilter =
    igWebhookClauses.length === 1
      ? igWebhookClauses[0]
      : igWebhookClauses.length > 1
        ? { $or: igWebhookClauses }
        : null;

  const agentMemoryClauses = [];
  if (solelyOwnedOrgIds.length > 0) {
    agentMemoryClauses.push({ organization: { $in: solelyOwnedOrgIds } });
  }
  if (deletedAgentIds.length > 0) {
    agentMemoryClauses.push({ agent: { $in: deletedAgentIds } });
  }
  const agentMemoryFilter =
    agentMemoryClauses.length === 1
      ? agentMemoryClauses[0]
      : agentMemoryClauses.length > 1
        ? { $or: agentMemoryClauses }
        : null;

  const broadcastMessageClauses = [];
  if (solelyOwnedOrgIds.length > 0) {
    broadcastMessageClauses.push({ organization: { $in: solelyOwnedOrgIds } });
  }
  if (deletedBroadcastIds.length > 0) {
    broadcastMessageClauses.push({ broadcast: { $in: deletedBroadcastIds } });
  }
  const broadcastMessageFilter =
    broadcastMessageClauses.length === 1
      ? broadcastMessageClauses[0]
      : broadcastMessageClauses.length > 1
        ? { $or: broadcastMessageClauses }
        : null;

  const meetingFullClauses = [{ user: userId }];
  if (solelyOwnedOrgIds.length > 0) {
    meetingFullClauses.push({ organization: { $in: solelyOwnedOrgIds } });
  }
  if (deletedAgentIds.length > 0) {
    meetingFullClauses.push({ agent: { $in: deletedAgentIds } });
  }
  const meetingFullFilter =
    meetingFullClauses.length === 1 ? meetingFullClauses[0] : { $or: meetingFullClauses };

  const auditLogClauses = [{ actor: userId }];
  if (solelyOwnedOrgIds.length > 0) {
    auditLogClauses.push({ organization: { $in: solelyOwnedOrgIds } });
  }
  const auditLogFilter =
    auditLogClauses.length === 1 ? auditLogClauses[0] : { $or: auditLogClauses };

  const systemErrorClauses = [{ userId: userIdStr }];
  if (deletedConversationIds.length > 0) {
    systemErrorClauses.push({ conversationId: { $in: deletedConversationIds.map(String) } });
  }
  const systemErrorFilter =
    systemErrorClauses.length === 1 ? systemErrorClauses[0] : { $or: systemErrorClauses };

  const fraudFilter = normalizedEmail
    ? { $or: [{ userId }, { email: normalizedEmail }] }
    : { userId };

  // 5. Cascade-delete all connected collections
  const deletedCounts = {};

  // Channels & webhooks
  deletedCounts.whatsappAccounts = await safeDeleteMany(WhatsappAccount, buildUserOrOrgFilter(userId, solelyOwnedOrgIds));
  deletedCounts.telegramAccounts = await safeDeleteMany(TelegramAccount, buildUserOrOrgFilter(userId, solelyOwnedOrgIds));
  deletedCounts.instagramAccounts = await safeDeleteMany(InstagramAccount, igFilter);
  deletedCounts.facebookAccounts = await safeDeleteMany(FacebookAccount, buildUserOrOrgFilter(userId, solelyOwnedOrgIds));
  deletedCounts.linkedinAccounts = await safeDeleteMany(LinkedInAccount, buildUserOrOrgFilter(userId, solelyOwnedOrgIds));
  deletedCounts.youtubeAccounts = await safeDeleteMany(YoutubeAccount, buildUserOrOrgFilter(userId, solelyOwnedOrgIds));
  deletedCounts.youtubeAutomations = await safeDeleteMany(YoutubeAutomation, buildUserOrOrgFilter(userId, solelyOwnedOrgIds));
  deletedCounts.instagramActionLogs =
    deletedInstagramAccountIds.length > 0
      ? await safeDeleteMany(InstagramActionLog, { instagramAccountId: { $in: deletedInstagramAccountIds } })
      : 0;
  deletedCounts.instagramWebhookEvents = await safeDeleteMany(InstagramWebhookEvent, igWebhookFilter);
  deletedCounts.integrations = await safeDeleteMany(Integration, orgOnlyFilter);
  deletedCounts.postAIToggles = await safeDeleteMany(PostAIToggle, orgOnlyFilter);
  deletedCounts.postAutomations = await safeDeleteMany(PostAutomation, orgOnlyFilter);
  deletedCounts.commentDmLogs = await safeDeleteMany(CommentDmLog, orgOnlyFilter);
  deletedCounts.webhookSubscriptions = await safeDeleteMany(WebhookSubscription, orgOnlyFilter);
  deletedCounts.webhookDeliveries = await safeDeleteMany(WebhookDelivery, orgOnlyFilter);

  // AI Agents, knowledge base, flows, keywords
  deletedCounts.agentMemories = await safeDeleteMany(AgentMemory, agentMemoryFilter);
  deletedCounts.globalKnowledgeBases = await safeDeleteMany(GlobalKnowledgeBase, orgOnlyFilter);
  deletedCounts.flows = await safeDeleteMany(Flow, orgOnlyFilter);
  deletedCounts.keywordTriggers = await safeDeleteMany(KeywordTrigger, keywordFilter);
  deletedCounts.agents = await safeDeleteMany(Agent, agentFilter);

  // Conversations, messages, contacts, broadcasts, campaigns, deals, meetings
  deletedCounts.messages =
    deletedConversationIds.length > 0
      ? await safeDeleteMany(Message, { conversationId: { $in: deletedConversationIds } })
      : 0;
  deletedCounts.conversations = await safeDeleteMany(Conversation, conversationFilter);
  deletedCounts.contacts = await safeDeleteMany(Contact, orgOnlyFilter);
  deletedCounts.contactGroups = await safeDeleteMany(ContactGroup, orgOnlyFilter);
  deletedCounts.contactMessages = normalizedEmail
    ? await safeDeleteMany(ContactMessage, { email: normalizedEmail })
    : 0;
  deletedCounts.optOuts = await safeDeleteMany(OptOut, orgOnlyFilter);
  deletedCounts.templates = await safeDeleteMany(Template, orgOnlyFilter);
  deletedCounts.broadcastMessages = await safeDeleteMany(BroadcastMessage, broadcastMessageFilter);
  deletedCounts.broadcasts = await safeDeleteMany(Broadcast, broadcastFilter);
  deletedCounts.campaigns = await safeDeleteMany(Campaign, orgOnlyFilter);
  deletedCounts.deals = await safeDeleteMany(Deal, orgOnlyFilter);
  deletedCounts.meetings = await safeDeleteMany(Meeting, meetingFullFilter);

  // Social Hub, Marketing Copilot, Notifications, Sales Partner / Payouts
  deletedCounts.socialPostJobs = await safeDeleteMany(SocialPostJob, socialJobFilter);
  deletedCounts.marketingCampaigns = await safeDeleteMany(MarketingCampaign, marketingFilter);
  deletedCounts.notifications = await safeDeleteMany(Notification, { user: userId });
  deletedCounts.partnerCommissions = await safeDeleteMany(PartnerCommission, {
    $or: [{ partner: userId }, { referredUser: userId }],
  });

  // Billing, payments, invoices, credits, usage, fraud/security, OTPs, logs, student records
  deletedCounts.payments = await safeDeleteMany(Payment, { user: userId });
  deletedCounts.invoices = await safeDeleteMany(Invoice, { user: userId });
  deletedCounts.creditTransactions = await safeDeleteMany(CreditTransaction, { user: userId });
  deletedCounts.apiUsageLogs = await safeDeleteMany(ApiUsageLog, { user: userId });
  deletedCounts.rateLimitConfigs = await safeDeleteMany(RateLimitConfig, { user: userId });
  deletedCounts.fraudEvents = await safeDeleteMany(FraudEvent, fraudFilter);
  deletedCounts.emailOtpVerifications = normalizedEmail
    ? await safeDeleteMany(EmailOtpVerification, { email: normalizedEmail })
    : 0;
  deletedCounts.adminSignupRequests = normalizedEmail
    ? await safeDeleteMany(AdminSignupRequest, { email: normalizedEmail })
    : 0;
  deletedCounts.auditLogs = await safeDeleteMany(AuditLog, auditLogFilter);
  deletedCounts.developerAuditLogs = await safeDeleteMany(DeveloperAuditLog, orgOnlyFilter);
  deletedCounts.systemErrorLogs = await safeDeleteMany(SystemErrorLog, systemErrorFilter);
  deletedCounts.studentMemories = await safeDeleteMany(StudentMemory, { studentId: userId });

  // Clean up solely-owned organizations
  deletedCounts.organizations =
    solelyOwnedOrgIds.length > 0
      ? await safeDeleteMany(Organization, { _id: { $in: solelyOwnedOrgIds } })
      : 0;
  deletedCounts.sharedOrganizationsUpdated = sharedOrganizationsUpdated;

  // 6. Clean up dangling references in shared/other documents
  await Promise.all([
    safeUpdateMany(Conversation, { assignedTo: userId }, { $set: { assignedTo: null } }),
    safeUpdateMany(Deal, { assignedTo: userId }, { $set: { assignedTo: null } }),
    safeUpdateMany(SystemErrorLog, { resolvedBy: userId }, { $set: { resolvedBy: null } }),
    safeUpdateMany(User, { referredByPartner: userId }, { $set: { referredByPartner: null } }),
    safeUpdateMany(Batch, { studentIds: userId }, { $pull: { studentIds: userId } }),
    safeUpdateMany(
      ClassSummary,
      { 'attendanceRecords.studentId': userId },
      { $pull: { attendanceRecords: { studentId: userId } } }
    ),
    solelyOwnedOrgIds.length > 0
      ? safeUpdateMany(
          User,
          { currentOrganization: { $in: solelyOwnedOrgIds } },
          { $unset: { currentOrganization: 1 } }
        )
      : Promise.resolve(0),
    solelyOwnedOrgIds.length > 0
      ? safeUpdateMany(
          DeveloperServiceClient,
          { allowedOrganizations: { $in: solelyOwnedOrgIds } },
          { $pull: { allowedOrganizations: { $in: solelyOwnedOrgIds } } }
        )
      : Promise.resolve(0),
  ]);

  deletedCounts.cloudinaryAssetsDeleted = cloudinarySummary.deleted;
  if (cloudinarySummary.failed > 0) {
    deletedCounts.cloudinaryAssetsFailed = cloudinarySummary.failed;
  }

  // 7. Finally delete the User document itself (skip legacy pre-hook since full cascade already ran)
  const deletedUser = await User.findByIdAndDelete(userId, { skipLegacyCascade: true });
  deletedCounts.users = deletedUser ? 1 : 0;

  logger.info(
    `[CascadeDelete] Permanently deleted user ${userIdStr} (${normalizedEmail}) and connected data.`,
    { deletedCounts }
  );

  return {
    deletedUserId: userIdStr,
    deletedEmail: targetUser.email,
    deletedCounts,
  };
}

module.exports = {
  permanentlyDeleteUserCascade,
  resolveUserOrganizations,
  cleanupCloudinaryAssets,
};
