const assert = require('assert');
const mongoose = require('mongoose');

// Ensure test-only env vars are set before importing models/middleware
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.GRAXION_PROXY_SECRET = 'test-graxion-proxy-secret-12345';
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
process.env.CLOUDINARY_API_KEY = 'demo-key';
process.env.CLOUDINARY_API_SECRET = 'demo-secret';

const User = require('../src/models/User');
const Organization = require('../src/models/Organization');
const WhatsappAccount = require('../src/models/WhatsappAccount');
const TelegramAccount = require('../src/models/TelegramAccount');
const InstagramAccount = require('../src/models/InstagramAccount');
const FacebookAccount = require('../src/models/FacebookAccount');
const LinkedInAccount = require('../src/models/LinkedInAccount');
const YoutubeAccount = require('../src/models/YoutubeAccount');
const YoutubeAutomation = require('../src/models/YoutubeAutomation');
const InstagramActionLog = require('../src/models/InstagramActionLog');
const InstagramWebhookEvent = require('../src/models/InstagramWebhookEvent');
const Integration = require('../src/models/Integration');
const PostAIToggle = require('../src/models/PostAIToggle');
const PostAutomation = require('../src/models/PostAutomation');
const CommentDmLog = require('../src/models/CommentDmLog');
const WebhookSubscription = require('../src/models/WebhookSubscription');
const WebhookDelivery = require('../src/models/WebhookDelivery');
const Agent = require('../src/models/Agent');
const AgentMemory = require('../src/models/AgentMemory');
const GlobalKnowledgeBase = require('../src/models/GlobalKnowledgeBase');
const Flow = require('../src/models/Flow');
const KeywordTrigger = require('../src/models/KeywordTrigger');
const Conversation = require('../src/models/Conversation');
const Message = require('../src/models/Message');
const Contact = require('../src/models/Contact');
const ContactGroup = require('../src/models/ContactGroup');
const ContactMessage = require('../src/models/ContactMessage');
const OptOut = require('../src/models/OptOut');
const Template = require('../src/models/Template');
const Broadcast = require('../src/models/Broadcast');
const BroadcastMessage = require('../src/models/BroadcastMessage');
const Campaign = require('../src/models/Campaign');
const Deal = require('../src/models/Deal');
const Meeting = require('../src/models/Meeting');
const SocialPostJob = require('../src/models/SocialPostJob');
const MarketingCampaign = require('../src/models/MarketingCampaign');
const Notification = require('../src/models/Notification');
const PartnerCommission = require('../src/models/PartnerCommission');
const Payment = require('../src/models/Payment');
const Invoice = require('../src/models/Invoice');
const CreditTransaction = require('../src/models/CreditTransaction');
const ApiUsageLog = require('../src/models/ApiUsageLog');
const RateLimitConfig = require('../src/models/RateLimitConfig');
const FraudEvent = require('../src/models/FraudEvent');
const EmailOtpVerification = require('../src/models/EmailOtpVerification');
const AdminSignupRequest = require('../src/models/AdminSignupRequest');
const AuditLog = require('../src/models/AuditLog');
const DeveloperAuditLog = require('../src/models/DeveloperAuditLog');
const DeveloperServiceClient = require('../src/models/DeveloperServiceClient');
const SystemErrorLog = require('../src/models/SystemErrorLog');
const StudentMemory = require('../src/models/StudentMemory');
const Batch = require('../src/models/Batch');
const ClassSummary = require('../src/models/ClassSummary');
const AdminActivity = require('../src/models/AdminActivity');

const CloudinaryService = require('../src/services/cloudinaryService');
const adminController = require('../src/controllers/adminController');
const { validateCsrf } = require('../src/middleware/csrf');
const { protect, restrictTo } = require('../src/middleware/auth');

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function makeQuery(result) {
  return {
    select: () => Promise.resolve(result),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
}

async function runTests() {
  let passed = 0;
  const run = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  // 1. Invalid ObjectId returns 400
  await run('rejects invalid ObjectId with 400', async () => {
    const req = {
      params: { id: 'not-a-valid-id' },
      user: { _id: 'graxion-proxy-admin', role: 'superadmin' },
      body: {},
      query: {},
    };
    const res = createMockRes();
    let capturedErr = null;
    await adminController.deleteUser(req, res, (err) => { capturedErr = err; });
    assert(capturedErr, 'Expected error for invalid ObjectId');
    assert.strictEqual(capturedErr.statusCode, 400);
  });

  // 2. Non-existent user returns 404
  await run('returns 404 when user does not exist', async () => {
    const missingId = new mongoose.Types.ObjectId().toString();
    const origFindById = User.findById;
    User.findById = async () => null;
    try {
      const req = {
        params: { id: missingId },
        user: { _id: 'graxion-proxy-admin', role: 'superadmin' },
        body: {},
        query: {},
      };
      const res = createMockRes();
      let capturedErr = null;
      await adminController.deleteUser(req, res, (err) => { capturedErr = err; });
      assert(capturedErr, 'Expected 404 error');
      assert.strictEqual(capturedErr.statusCode, 404);
    } finally {
      User.findById = origFindById;
    }
  });

  // 3. Self-delete prevention returns 400
  await run('blocks authenticated admin from deleting own account (400)', async () => {
    const selfId = new mongoose.Types.ObjectId();
    const origFindById = User.findById;
    User.findById = async () => ({ _id: selfId, email: 'admin@graxion.in', role: 'admin' });
    try {
      const req = {
        params: { id: selfId.toString() },
        user: { _id: selfId, email: 'admin@graxion.in', role: 'admin' },
        body: {},
        query: {},
      };
      const res = createMockRes();
      let capturedErr = null;
      await adminController.deleteUser(req, res, (err) => { capturedErr = err; });
      assert(capturedErr, 'Expected 400 self-delete error');
      assert.strictEqual(capturedErr.statusCode, 400);
    } finally {
      User.findById = origFindById;
    }
  });

  // 4. confirmEmail mismatch in body returns 400
  await run('rejects mismatched confirmEmail in body (400)', async () => {
    const targetId = new mongoose.Types.ObjectId();
    const origFindById = User.findById;
    User.findById = async () => ({ _id: targetId, email: 'target@example.com' });
    try {
      const req = {
        params: { id: targetId.toString() },
        user: { _id: 'graxion-proxy-admin', role: 'superadmin' },
        body: { confirmEmail: 'wrong@example.com' },
        query: {},
      };
      const res = createMockRes();
      let capturedErr = null;
      await adminController.deleteUser(req, res, (err) => { capturedErr = err; });
      assert(capturedErr, 'Expected 400 confirmEmail mismatch');
      assert.strictEqual(capturedErr.statusCode, 400);
    } finally {
      User.findById = origFindById;
    }
  });

  // 5. Full cascade delete with org ownership resolution, Cloudinary safe failure, and AdminActivity audit
  await run('cascade-deletes all connected models, preserves shared orgs, cleans Cloudinary safely, and logs AdminActivity', async () => {
    const targetUserId = new mongoose.Types.ObjectId();
    const otherAdminId = new mongoose.Types.ObjectId();
    const soleOrgId = new mongoose.Types.ObjectId();
    const sharedOrgId = new mongoose.Types.ObjectId();
    const igAccountId = new mongoose.Types.ObjectId();
    const agentId = new mongoose.Types.ObjectId();
    const conversationId = new mongoose.Types.ObjectId();
    const broadcastId = new mongoose.Types.ObjectId();

    const targetUser = {
      _id: targetUserId,
      email: 'Alice.User@Example.com',
      avatar: 'https://res.cloudinary.com/demo-cloud/image/upload/v1700000000/avatars/alice.png',
    };

    const patches = [];
    const stub = (obj, method, fn) => {
      patches.push([obj, method, obj[method]]);
      obj[method] = fn;
    };

    const orgUpdates = [];
    const cloudinaryDeletes = [];
    const createdActivities = [];
    const deletedModelCalls = {};

    try {
      stub(User, 'findById', async (id) => (String(id) === String(targetUserId) ? targetUser : null));
      stub(User, 'findByIdAndDelete', async (id) => (String(id) === String(targetUserId) ? targetUser : null));
      stub(User, 'updateMany', async () => ({ modifiedCount: 1 }));

      stub(Organization, 'find', () =>
        makeQuery([
          {
            _id: soleOrgId,
            owner: targetUserId,
            members: [{ user: targetUserId, role: 'owner' }],
          },
          {
            _id: sharedOrgId,
            owner: targetUserId,
            members: [
              { user: targetUserId, role: 'owner' },
              { user: otherAdminId, role: 'admin' },
            ],
          },
        ])
      );
      stub(Organization, 'updateOne', async (filter, update) => {
        orgUpdates.push({ filter, update });
        return { modifiedCount: 1 };
      });
      stub(Organization, 'deleteMany', async (filter) => {
        deletedModelCalls.Organization = filter;
        return { deletedCount: 1 };
      });

      stub(InstagramAccount, 'find', () => makeQuery([{ _id: igAccountId }]));
      stub(Agent, 'find', () => makeQuery([{ _id: agentId, avatar: 'https://res.cloudinary.com/demo-cloud/image/upload/v1/agents/bot.jpg' }]));
      stub(Conversation, 'find', () => makeQuery([{ _id: conversationId }]));
      stub(SocialPostJob, 'find', () =>
        makeQuery([
          {
            masterContent: {
              mediaUrls: ['https://res.cloudinary.com/demo-cloud/video/upload/v1/social_hub/reel1.mp4'],
            },
            executions: [],
          },
        ])
      );
      stub(MarketingCampaign, 'find', () => makeQuery([]));
      stub(Meeting, 'find', () => makeQuery([]));
      stub(Broadcast, 'find', () => makeQuery([{ _id: broadcastId }]));
      stub(KeywordTrigger, 'find', () => makeQuery([]));
      stub(Message, 'find', () => makeQuery([]));

      // Simulate Cloudinary: succeed on 2 assets, fail safely on 1 asset
      stub(CloudinaryService, 'delete', async (publicId, options) => {
        cloudinaryDeletes.push({ publicId, options });
        if (publicId.includes('reel1')) {
          throw new Error('Simulated Cloudinary network timeout');
        }
        return true;
      });

      const deleteModels = [
        ['WhatsappAccount', WhatsappAccount, 1],
        ['TelegramAccount', TelegramAccount, 1],
        ['InstagramAccount', InstagramAccount, 1],
        ['FacebookAccount', FacebookAccount, 1],
        ['LinkedInAccount', LinkedInAccount, 1],
        ['YoutubeAccount', YoutubeAccount, 1],
        ['YoutubeAutomation', YoutubeAutomation, 1],
        ['InstagramActionLog', InstagramActionLog, 2],
        ['InstagramWebhookEvent', InstagramWebhookEvent, 3],
        ['Integration', Integration, 1],
        ['PostAIToggle', PostAIToggle, 1],
        ['PostAutomation', PostAutomation, 1],
        ['CommentDmLog', CommentDmLog, 2],
        ['WebhookSubscription', WebhookSubscription, 1],
        ['WebhookDelivery', WebhookDelivery, 4],
        ['AgentMemory', AgentMemory, 2],
        ['GlobalKnowledgeBase', GlobalKnowledgeBase, 1],
        ['Flow', Flow, 2],
        ['KeywordTrigger', KeywordTrigger, 1],
        ['Agent', Agent, 1],
        ['Message', Message, 15],
        ['Conversation', Conversation, 2],
        ['Contact', Contact, 10],
        ['ContactGroup', ContactGroup, 2],
        ['ContactMessage', ContactMessage, 1],
        ['OptOut', OptOut, 1],
        ['Template', Template, 2],
        ['BroadcastMessage', BroadcastMessage, 5],
        ['Broadcast', Broadcast, 1],
        ['Campaign', Campaign, 1],
        ['Deal', Deal, 3],
        ['Meeting', Meeting, 1],
        ['SocialPostJob', SocialPostJob, 2],
        ['MarketingCampaign', MarketingCampaign, 1],
        ['Notification', Notification, 4],
        ['PartnerCommission', PartnerCommission, 1],
        ['Payment', Payment, 2],
        ['Invoice', Invoice, 2],
        ['CreditTransaction', CreditTransaction, 6],
        ['ApiUsageLog', ApiUsageLog, 3],
        ['RateLimitConfig', RateLimitConfig, 1],
        ['FraudEvent', FraudEvent, 1],
        ['EmailOtpVerification', EmailOtpVerification, 1],
        ['AdminSignupRequest', AdminSignupRequest, 0],
        ['AuditLog', AuditLog, 5],
        ['DeveloperAuditLog', DeveloperAuditLog, 1],
        ['SystemErrorLog', SystemErrorLog, 2],
        ['StudentMemory', StudentMemory, 1],
      ];

      for (const [name, Model, count] of deleteModels) {
        stub(Model, 'deleteMany', async (filter) => {
          deletedModelCalls[name] = filter;
          return { deletedCount: count };
        });
      }

      for (const Model of [Conversation, Deal, SystemErrorLog, Batch, ClassSummary, DeveloperServiceClient]) {
        stub(Model, 'updateMany', async () => ({ modifiedCount: 1 }));
      }

      stub(AdminActivity, 'create', async (doc) => {
        createdActivities.push(doc);
        return doc;
      });

      const req = {
        params: { id: targetUserId.toString() },
        query: { cascade: 'true', deleteAllData: 'true', deleteConnectedData: 'true' },
        body: { confirmEmail: 'alice.user@example.com' }, // case-insensitive match
        headers: { 'x-forwarded-for': '127.0.0.1', 'user-agent': 'Flow-Admin-Test' },
        socket: { remoteAddress: '127.0.0.1' },
        user: { _id: 'graxion-proxy-admin', role: 'superadmin' },
      };
      const res = createMockRes();
      let capturedErr = null;

      await adminController.deleteUser(req, res, (err) => { capturedErr = err; });
      assert.strictEqual(capturedErr, null, `Unexpected error: ${capturedErr?.message}`);
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.message, 'User and all connected system data permanently deleted');
      assert.strictEqual(res.body.data.deletedUserId, targetUserId.toString());
      assert.strictEqual(res.body.data.deletedEmail, 'Alice.User@Example.com');

      const counts = res.body.data.deletedCounts;
      assert.strictEqual(counts.users, 1);
      assert.strictEqual(counts.organizations, 1);
      assert.strictEqual(counts.sharedOrganizationsUpdated, 1);
      assert.strictEqual(counts.messages, 15);
      assert.strictEqual(counts.whatsappAccounts, 1);
      assert.strictEqual(counts.instagramAccounts, 1);
      assert.strictEqual(counts.payments, 2);
      assert.strictEqual(counts.emailOtpVerifications, 1);
      assert.strictEqual(counts.cloudinaryAssetsDeleted, 2);
      assert.strictEqual(counts.cloudinaryAssetsFailed, 1);

      // Verify shared organization transferred ownership to otherAdminId and removed targetUserId
      assert.strictEqual(orgUpdates.length, 1);
      assert.strictEqual(String(orgUpdates[0].filter._id), String(sharedOrgId));
      assert.strictEqual(String(orgUpdates[0].update.$set.owner), String(otherAdminId));
      assert.strictEqual(orgUpdates[0].update.$set.members.length, 1);
      assert.strictEqual(String(orgUpdates[0].update.$set.members[0].user), String(otherAdminId));
      assert.strictEqual(orgUpdates[0].update.$set.members[0].role, 'owner');

      // Verify ONLY solelyOwnedOrgId was deleted
      assert.deepStrictEqual(deletedModelCalls.Organization, { _id: { $in: [soleOrgId] } });

      // Verify Cloudinary attempted all 3 unique assets with proper resource types
      assert.strictEqual(cloudinaryDeletes.length, 3);
      const videoCall = cloudinaryDeletes.find((c) => c.publicId.includes('reel1'));
      assert(videoCall && videoCall.options.resource_type === 'video', 'Expected video resource_type for mp4');

      // Verify AdminActivity audit log was recorded even for superadmin / proxy admin
      assert.strictEqual(createdActivities.length, 1);
      assert.strictEqual(createdActivities[0].action, 'delete_user');
      assert.strictEqual(createdActivities[0].adminId, 'graxion-proxy-admin');
      assert(createdActivities[0].details.includes(targetUserId.toString()));
      assert(createdActivities[0].details.includes('Alice.User@Example.com'));
    } finally {
      for (const [obj, method, orig] of patches.reverse()) {
        obj[method] = orig;
      }
    }
  });

  // 6. CSRF & Auth middleware checks for proxy DELETE requests
  await run('CSRF allows DELETE /api/admin/users/:id with valid x-graxion-proxy-secret', async () => {
    const req = {
      method: 'DELETE',
      originalUrl: '/api/admin/users/507f1f77bcf86cd799439011?cascade=true',
      headers: { 'x-graxion-proxy-secret': process.env.GRAXION_PROXY_SECRET },
      cookies: {},
    };
    let nextErr = 'NOT_CALLED';
    validateCsrf(req, {}, (err) => { nextErr = err || null; });
    assert.strictEqual(nextErr, null);

    // Also verify protect + restrictTo accept proxy secret
    let authErr = 'NOT_CALLED';
    await protect(req, {}, (err) => { authErr = err || null; });
    assert.strictEqual(authErr, null);
    assert.strictEqual(req.user.role, 'superadmin');

    let roleErr = 'NOT_CALLED';
    restrictTo('admin', 'superadmin')(req, {}, (err) => { roleErr = err || null; });
    assert.strictEqual(roleErr, null);
  });

  await run('CSRF blocks DELETE /api/admin/users/:id with wrong proxy secret and no CSRF token', async () => {
    const req = {
      method: 'DELETE',
      originalUrl: '/api/admin/users/507f1f77bcf86cd799439011',
      headers: { 'x-graxion-proxy-secret': 'wrong-secret' },
      cookies: {},
    };
    let nextErr = null;
    validateCsrf(req, {}, (err) => { nextErr = err; });
    assert(nextErr, 'Expected CSRF block');
    assert.strictEqual(nextErr.statusCode, 403);
  });

  await run('CSRF allows Bearer DELETE on /api/admin and /admin even with domain cookies, while still blocking cookie-only DELETE without CSRF token', async () => {
    const bearerReq = {
      method: 'DELETE',
      originalUrl: '/admin/users/507f1f77bcf86cd799439011',
      headers: { authorization: 'Bearer some.jwt.token' },
      cookies: { token: 'unrelated-domain-cookie' },
    };
    let bearerErr = 'NOT_CALLED';
    validateCsrf(bearerReq, {}, (err) => { bearerErr = err || null; });
    assert.strictEqual(bearerErr, null);

    const cookieReq = {
      method: 'DELETE',
      originalUrl: '/api/admin/users/507f1f77bcf86cd799439011',
      headers: {},
      cookies: { token: 'browser-cookie-jwt' },
    };
    let cookieErr = null;
    validateCsrf(cookieReq, {}, (err) => { cookieErr = err; });
    assert(cookieErr, 'Expected cookie-authenticated DELETE without CSRF token to be blocked');
    assert.strictEqual(cookieErr.statusCode, 403);
  });

  // 7. Express router + JSON body + query params + CORS + CSRF end-to-end check
  await run('Express DELETE /api/admin/users/:id accepts optional JSON body and query params with proxy secret', async () => {
    const express = require('express');
    const cors = require('cors');
    const cookieParser = require('cookie-parser');
    const http = require('http');
    const adminRoutes = require('../src/routes/admin');

    const app = express();
    app.use(cors({
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'x-graxion-proxy-secret'],
    }));
    app.use(express.json());
    app.use(cookieParser());
    app.use(validateCsrf);
    app.use('/api/admin', adminRoutes);
    app.use((err, req, res, next) => {
      res.status(err.statusCode || 500).json({ success: false, message: err.message });
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const origFindById = User.findById;
    const missingId = new mongoose.Types.ObjectId().toString();
    User.findById = async () => null;

    try {
      const port = server.address().port;
      const response = await new Promise((resolve, reject) => {
        const payload = JSON.stringify({
          cascade: true,
          deleteAllData: true,
          deleteConnectedData: true,
          confirmEmail: 'test@example.com',
        });
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: `/api/admin/users/${missingId}?cascade=true&deleteAllData=true`,
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
              'x-graxion-proxy-secret': process.env.GRAXION_PROXY_SECRET,
              Origin: 'https://flow.graxion.in',
            },
          },
          (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) }));
          }
        );
        req.on('error', reject);
        req.write(payload);
        req.end();
      });

      // Reaching 404 proves CORS, express.json on DELETE, CSRF bypass, protect, restrictTo, and route matching all succeeded
      assert.strictEqual(response.status, 404);
      assert.strictEqual(response.body.message, 'User not found.');
      assert.strictEqual(response.headers['access-control-allow-origin'], 'https://flow.graxion.in');
    } finally {
      User.findById = origFindById;
      await new Promise((resolve) => server.close(resolve));
    }
  });

  console.log(`\nAll ${passed} admin cascade deletion tests passed!`);
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test failed:', err);
    process.exit(1);
  });
