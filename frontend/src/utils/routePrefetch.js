// Prefetch lazy-loaded dashboard route chunks on hover/touchstart/focus
// so navigation feels instant on both mobile and desktop networks.

const prefetched = new Set();

const ROUTE_LOADERS = {
  '/app/dashboard': () => import('../pages/DashboardPage'),
  '/app/conversations': () => import('../pages/ConversationsPage'),
  '/app/contacts': () => import('../pages/ContactsPage'),
  '/app/leads': () => import('../pages/LeadsDashboardPage'),
  '/app/deals': () => import('../pages/DealsPipeline'),
  '/app/analytics': () => import('../pages/AnalyticsPage'),
  '/app/broadcast': () => import('../pages/BroadcastPage'),
  '/app/campaigns': () => import('../pages/CampaignsPage'),
  '/app/templates': () => import('../pages/TemplatesPage'),
  '/app/agents': () => import('../pages/AgentsPage'),
  '/app/keyword-triggers': () => import('../pages/KeywordTriggersPage'),
  '/app/flow-builder': () => import('../pages/FlowBuilderPage'),
  '/app/social-hub': () => import('../pages/SocialPublishingPage'),
  '/app/whatsapp-marketing': () => import('../pages/WhatsAppMarketingSetup'),
  '/app/automation': () => import('../pages/AutomationHubPage'),
  '/app/automation/instagram': () => import('../pages/InstagramToolPage'),
  '/app/automation/youtube': () => import('../pages/YouTubeToolPage'),
  '/app/automation/facebook': () => import('../pages/FacebookToolPage'),
  '/app/automation/linkedin': () => import('../pages/LinkedInToolPage'),
  '/app/telegram/bot-management': () => import('../telegram/TelegramHubPage'),
  '/app/telegram/form-bot': () => import('../telegram/TelegramHubPage'),
  '/app/web-bot': () => import('../pages/WebBotPage'),
  '/app/integrations': () => import('../pages/IntegrationsPage'),
  '/app/quality': () => import('../pages/QualityRatingPage'),
  '/app/partner-dashboard': () => import('../pages/SalesPartnerDashboard'),
  '/app/team': () => import('../pages/TeamManagementPage'),
  '/app/billing': () => import('../pages/BillingPage'),
  '/app/settings': () => import('../pages/SettingsPage'),
  '/app/admin-logs': () => import('../pages/AdminLogsPage'),
  '/app/instagram': () => import('../pages/InstagramAnalyticsPage'),
  '/app/youtube': () => import('../pages/YouTubeAnalyticsPage'),
  '/app/facebook': () => import('../pages/FacebookAnalyticsPage'),
  '/app/whatsapp': () => import('../pages/WhatsAppAnalyticsPage'),
};

export function prefetchRoute(path) {
  if (!path || typeof path !== 'string') return;
  const cleanPath = path.split('?')[0];
  if (prefetched.has(cleanPath)) return;
  const loader = ROUTE_LOADERS[cleanPath];
  if (!loader) return;
  prefetched.add(cleanPath);
  loader().catch(() => {
    prefetched.delete(cleanPath);
  });
}
