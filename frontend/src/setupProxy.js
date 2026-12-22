const crypto = require('crypto');

module.exports = function(app) {
  // CSRF token endpoint
  app.get('/api/auth/csrf', (req, res) => {
    const csrfToken = crypto.randomBytes(32).toString('hex');
    res.cookie('_csrfSecret', crypto.randomBytes(32).toString('hex'), {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
    });
    res.status(200).json({
      status: 'success',
      csrfToken: csrfToken,
    });
  });

  // Public branding settings endpoint
  app.get('/api/admin/settings/public', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        branding_site_name: 'Graxion Flow',
        branding_tagline: 'Premium Social Operations',
        branding_hero_title: 'Manage social without the chaos.',
        branding_hero_subtitle: 'Graxion Flow brings YouTube, Instagram, and WhatsApp into one beautiful workspace. Schedule, reply, and automate—all in one place.',
        branding_contact_email: 'hello@graxion.in',
        branding_contact_phone: '+1 (800) 123-4567',
        branding_footer_text: '© 2026 Graxion. All rights reserved.',
        registration_enabled: true,
      },
    });
  });

  // Feature flags endpoint
  app.get('/api/feature-flags/evaluate', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        flags: {
          enable_ai_agent: true,
          enable_analytics: true,
          enable_workflows: true,
        },
      },
    });
  });

  // User auth profile mock for dev preview
  app.get('/api/auth/me', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        user: {
          _id: 'usr_demo_101',
          name: 'Graxion Admin',
          email: 'admin@graxion.in',
          role: 'admin',
          currentOrganization: 'org_main_01',
          subscription: {
            plan: 'enterprise',
            status: 'active',
            currentPeriodEnd: '2026-12-31T23:59:59Z'
          }
        }
      }
    });
  });

  // Agency overview data for Dashboard
  app.get('/api/analytics/agency-overview', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        globalQuota: {
          messagesLimit: 50000,
          messagesUsed: 14820,
          creditsTotal: 100000,
          creditsUsed: 28450,
        },
        organizations: [
          {
            _id: 'org_1',
            name: 'Apex Global Retail',
            slug: 'apex-global',
            messages: 6420,
            tokens: 184500,
            conversations: 1240,
          },
          {
            _id: 'org_2',
            name: 'NovaTech Solutions',
            slug: 'novatech',
            messages: 4180,
            tokens: 122400,
            conversations: 890,
          },
          {
            _id: 'org_3',
            name: 'UrbanStyle E-commerce',
            slug: 'urbanstyle',
            messages: 2850,
            tokens: 76200,
            conversations: 630,
          },
          {
            _id: 'org_4',
            name: 'Solace Healthcare',
            slug: 'solace-health',
            messages: 1370,
            tokens: 39100,
            conversations: 280,
          }
        ]
      }
    });
  });

  // Organizations list
  app.get('/api/organizations', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        organizations: [
          { _id: 'org_1', name: 'Apex Global Retail', slug: 'apex-global', role: 'admin' },
          { _id: 'org_2', name: 'NovaTech Solutions', slug: 'novatech', role: 'admin' },
          { _id: 'org_3', name: 'UrbanStyle E-commerce', slug: 'urbanstyle', role: 'member' }
        ]
      }
    });
  });

  // Notifications endpoint
  app.get('/api/notifications', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { notifications: [] }
    });
  });

  app.get('/api/notifications/unread-count', (req, res) => {
    res.status(200).json({
      status: 'success',
      count: 0
    });
  });

  // Partner Dashboard endpoint
  app.get('/api/partner/dashboard', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        partnerCode: 'SP-FLOW2026',
        commissionRate: 20,
        commissionType: 'PERCENTAGE',
        minPayoutThreshold: 1000,
        totalReferrals: 12,
        totalEarned: 24500,
        pendingPayout: 4200,
        paidOut: 20300,
        referredUsers: [
          {
            _id: 'ref_1',
            name: 'Priya Sharma',
            email: 'pr***@apexretail.com',
            createdAt: '2026-09-18T10:30:00Z',
            subscription: { plan: 'enterprise' },
            commissionEarned: 8000
          },
          {
            _id: 'ref_2',
            name: 'Vikram Mehta',
            email: 'vi***@novatech.io',
            createdAt: '2026-09-21T14:15:00Z',
            subscription: { plan: 'pro' },
            commissionEarned: 4500
          },
          {
            _id: 'ref_3',
            name: 'Rohit Verma',
            email: 'ro***@urbanstyle.co',
            createdAt: '2026-09-24T09:00:00Z',
            subscription: { plan: 'growth' },
            commissionEarned: 3200
          },
          {
            _id: 'ref_4',
            name: 'Sneha Patel',
            email: 'sn***@growthpulse.in',
            createdAt: '2026-09-26T16:45:00Z',
            subscription: { plan: 'starter' },
            commissionEarned: 1800
          },
          {
            _id: 'ref_5',
            name: 'Aman Gupta',
            email: 'am***@cloudreach.org',
            createdAt: '2026-09-27T11:20:00Z',
            subscription: { plan: 'free' },
            commissionEarned: 0
          }
        ],
        recentCommissions: []
      }
    });
  });

  // Analytics & traffic tracking endpoints
  app.post(['/api/public/track', '/api/analytics/track'], (req, res) => {
    res.status(200).json({
      status: 'success',
      tracked: true,
    });
  });

  // Array-returning endpoints used by IntegrationsPage and Social Hub callers
  app.get(['/api/social-hub/accounts', '/api/integrations'], (req, res) => {
    res.status(200).json({
      status: 'success',
      data: []
    });
  });

  // Telegram Bot Management & Form Bot read endpoints for dev preview
  app.get('/api/telegram/accounts', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { accounts: [] }
    });
  });

  app.get('/api/telegram/accounts/:id/webhook-status', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        registeredUrl: '',
        expectedUrl: '',
        matches: false,
        pendingUpdateCount: 0,
        lastErrorMessage: null,
        hasRequiredUpdates: false,
      }
    });
  });

  app.get('/api/telegram/form-bot/overview', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        stats: {
          totalForms: 0,
          publishedForms: 0,
          totalSubmissions: 0,
          activeSessions: 0,
          connectedBots: 0,
          botEnabled: false,
        }
      }
    });
  });

  app.get('/api/telegram/form-bot/bots', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { bots: [] }
    });
  });

  app.get('/api/telegram/form-bot/config', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        config: {
          enabled: false,
          formOnlyMode: false,
          telegramAccount: null,
          entryCommand: '/forms',
          defaultFormId: null,
          welcomeMessage: 'Welcome! Please choose a form below to get started.',
          cancelMessage: 'Form cancelled. Send your form command anytime to start again.',
          restartMessage: 'Restarting the form from the first question.',
          fallbackInvalidMessage: 'Please provide a valid response to continue.',
          sessionTimeoutMinutes: 60,
          allowMultipleSubmissions: true,
          notifyChatId: '',
        }
      }
    });
  });

  app.get('/api/telegram/form-bot/forms', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { forms: [] }
    });
  });

  app.get('/api/telegram/form-bot/submissions', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { submissions: [], total: 0 }
    });
  });

  app.get('/api/telegram/form-bot/logs', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { logs: [] }
    });
  });

  // Billing read endpoints for dev preview (matches backend/src/controllers/billingController.js shapes)
  app.get('/api/billing/plans', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        plans: [
          {
            id: 'starter',
            label: 'Starter',
            amount: 59900,
            amountInRupees: 599,
            messages: 1000,
            agents: 3,
            credits: 500,
            description: 'Essential automation tools for growing teams',
          },
          {
            id: 'pro',
            label: 'Pro',
            amount: 79900,
            amountInRupees: 799,
            messages: 5000,
            agents: 10,
            credits: 2000,
            description: 'Advanced workflows and priority support',
          },
          {
            id: 'enterprise',
            label: 'Enterprise',
            amount: 99900,
            amountInRupees: 999,
            messages: 50000,
            agents: 50,
            credits: 10000,
            description: 'High-volume automation with dedicated support',
          },
        ],
        currentPlan: 'enterprise',
      }
    });
  });

  app.get('/api/billing/history', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { payments: [] }
    });
  });

  app.get('/api/billing/credits/history', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: { transactions: [], total: 0 }
    });
  });

  // Catch-all for any other /api/* route: ALWAYS return JSON, NEVER index.html!
  app.use('/api', (req, res) => {
    res.status(200).json({
      status: 'success',
      data: {}
    });
  });
};

