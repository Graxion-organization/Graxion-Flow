import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from "react";
import { Outlet, NavLink, useNavigate, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  Bot,
  MessageSquare,
  Smartphone,
  CreditCard,
  Settings,
  LogOut,
  Menu,
  X,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Share2,
  CheckCheck,
  MessageCircle,
  AlertTriangle,
  Info,
  Target,
  Sparkles,
  Briefcase,
  ShieldCheck,
  Building2,
  Plus,
  Users,
  Megaphone,
  Workflow,
  BarChart3,
  Database,
  PlayCircle,
  Zap,
  FileText,
  Shield,
  DollarSign,
  Search,
  Server,
  Send,
  ClipboardList,
  PanelLeft,
  Globe
} from "lucide-react";
import { getSocket } from "../../utils/socket";
import { useAuthStore, useNotificationStore, useOrganizationStore, useBrandingStore } from "../../store";
import { notificationAPI, socialHubAPI, authAPI, organizationAPI } from "../../services/api";
import toast from "react-hot-toast";
import { formatDistanceToNow } from "date-fns";
import OrganizationSwitcher from "./OrganizationSwitcher";
import OnboardingGateway from "./OnboardingGateway";
import CommandPalette from "./CommandPalette";
import RadialNavOrb from "./RadialNavOrb";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "framer-motion";
import { prefetchRoute } from "../../utils/routePrefetch";
import { onServerReconnected } from "../../utils/serverRecovery";

// Shared mapping for Admin Panel branding sidebar_settings toggles
const SIDEBAR_SETTING_KEYS = {
  "Home": "Overview",
  "Analytics": "Analytics",
  "Live Inbox": "Live Inbox",
  "Customers": "Customers",
  "Deals Pipeline": "Deals Pipeline",
  "Leads": "Leads",
  "Broadcasts": "Broadcasts",
  "Campaigns": "Campaigns",
  "Templates": "Templates",
  "My AI Team": "My AI Team",
  "Auto-Replies": "Auto-Replies",
  "Chat Flows": "Chat Flows",
  "Social Hub": "Social Hub",
  "Social Auto-DM": "Auto Comments",
  "WhatsApp Setup": "WhatsApp Setup",
  "Telegram": "Telegram",
  "Bot Management": "Telegram",
  "Form Bot": "Telegram",
  "Web Bot": "Web Bot",
  "Integrations": "Integrations",
  "Meta Quality": "Meta Quality",
  "Sales Partner": "Sales Partner",
  "Team": "Team Management",
  "Settings": "Settings",
  "Billing": "Billing"
};

// Clean 5-group SaaS Sidebar Architecture
const SIDEBAR_GROUPS = [
  {
    title: "Core",
    items: [
      { to: "/app/dashboard", icon: LayoutDashboard, label: "Home", minRole: "viewer" },
      { to: "/app/conversations", icon: MessageSquare, label: "Live Inbox", minRole: "viewer" },
      { to: "/app/analytics", icon: BarChart3, label: "Analytics", minRole: "viewer" },
    ]
  },
  {
    title: "CRM",
    items: [
      { to: "/app/contacts", icon: Users, label: "Customers", minRole: "viewer" },
      { to: "/app/leads", icon: Target, label: "Leads", minRole: "viewer" },
      { to: "/app/deals", icon: Briefcase, label: "Deals Pipeline", minRole: "viewer" },
    ]
  },
  {
    title: "Growth",
    items: [
      { to: "/app/broadcast", icon: PlayCircle, label: "Broadcasts", minRole: "editor" },
      { to: "/app/campaigns", icon: Megaphone, label: "Campaigns", minRole: "editor" },
      { to: "/app/templates", icon: FileText, label: "Templates", minRole: "admin" },
      { to: "/app/agents", icon: Bot, label: "My AI Team", minRole: "admin" },
      { to: "/app/keyword-triggers", icon: Zap, label: "Auto-Replies", minRole: "admin" },
      { to: "/app/flow-builder", icon: Workflow, label: "Chat Flows", minRole: "admin" },
      { to: "/app/social-hub", icon: Share2, label: "Social Hub", minRole: "editor" },
    ]
  },
  {
    title: "Channels",
    items: [
      { to: "/app/whatsapp-marketing", icon: Smartphone, label: "WhatsApp Setup", minRole: "admin" },
      { to: "/app/automation/instagram", matchPrefix: "/app/automation", icon: MessageCircle, label: "Social Auto-DM", minRole: "editor" },
      {
        to: "/app/telegram",
        matchPrefix: "/app/telegram",
        icon: Send,
        label: "Telegram",
        minRole: "viewer",
        children: [
          { to: "/app/telegram/bot-management", icon: Bot, label: "Bot Management", minRole: "admin" },
          { to: "/app/telegram/form-bot", icon: ClipboardList, label: "Form Bot", minRole: "viewer" },
        ]
      },
      { to: "/app/web-bot", icon: Globe, label: "Web Bot", minRole: "admin" },
      { to: "/app/integrations", icon: Database, label: "Integrations", minRole: "admin" },
      { to: "/app/quality", icon: ShieldCheck, label: "Meta Quality", minRole: "admin" },
    ]
  },
  {
    title: "Workspace",
    items: [
      { to: "/app/partner-dashboard", icon: DollarSign, label: "Sales Partner", minRole: "sales_partner" },
      { to: "/app/team", icon: Users, label: "Team", minRole: "admin" },
      { to: "/app/billing", icon: CreditCard, label: "Billing", minRole: "viewer" },
      { to: "/app/settings", icon: Settings, label: "Settings", minRole: "viewer" },
      { to: "/app/admin-logs", icon: Server, label: "Admin Logs", minRole: "viewer", systemAdminOnly: true },
    ]
  }
];

const ROLE_LEVELS = { owner: 4, admin: 3, editor: 2, viewer: 1 };

const PLATFORM_ANALYTICS_ITEMS = [
  { to: "/app/instagram", icon: Share2, label: "Instagram", groupTitle: "Core", parentLabel: "Analytics", displayLabel: "Analytics · Instagram", minRole: "viewer" },
  { to: "/app/youtube", icon: PlayCircle, label: "YouTube", groupTitle: "Core", parentLabel: "Analytics", displayLabel: "Analytics · YouTube", minRole: "viewer" },
  { to: "/app/facebook", icon: BarChart3, label: "Facebook", groupTitle: "Core", parentLabel: "Analytics", displayLabel: "Analytics · Facebook", minRole: "viewer" },
  { to: "/app/whatsapp", icon: Smartphone, label: "WhatsApp", groupTitle: "Core", parentLabel: "Analytics", displayLabel: "Analytics · WhatsApp", minRole: "viewer" },
];

const notifTypeIcon = {
  new_message: <MessageCircle size={14} />,
  human_handoff: <AlertTriangle size={14} />,
  system: <Info size={14} />,
};

function NotificationItem({ notif, onNavigate, isDark }) {
  const timeAgo = notif.timestamp ? formatDistanceToNow(new Date(notif.timestamp), { addSuffix: true }) : "";
  const typeColor = {
    new_message: isDark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-100 text-emerald-700",
    human_handoff: isDark ? "bg-rose-500/20 text-rose-300" : "bg-rose-100 text-rose-700",
    system: isDark ? "bg-sky-500/20 text-sky-300" : "bg-sky-100 text-sky-700",
  };

  return (
    <button
      onClick={() => onNavigate(notif)}
      className={`w-full text-left px-4 py-3.5 flex gap-3 border-b transition-colors ${
        isDark ? `border-white/5 hover:bg-white/5 ${!notif.read ? "bg-white/5" : ""}` : `border-slate-100 hover:bg-slate-50 ${!notif.read ? "bg-[#FF6A00]/10" : ""}`
      }`}
    >
      <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${typeColor[notif.type] || (isDark ? "bg-white/10 text-slate-200" : "bg-slate-100 text-slate-600")}`}>
        {notifTypeIcon[notif.type] || <Info size={14} />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className={`text-xs font-semibold truncate ${isDark ? "text-slate-100" : "text-slate-800"}`}>{notif.title}</p>
          {!notif.read && <span className="w-2 h-2 bg-[#FF6A00] rounded-full shrink-0 mt-1 shadow-[0_0_8px_rgba(255,106,0,0.6)]" />}
        </div>
        <p className={`text-xs mt-0.5 line-clamp-2 leading-relaxed ${isDark ? "text-slate-300" : "text-slate-500"}`}>{notif.message}</p>
        <span className="text-[11px] text-slate-400 tabular-nums">{timeAgo}</span>
      </div>
    </button>
  );
}

const SidebarStatusWidget = ({ user, isDark, isSidebarCollapsed }) => {
  const navigate = useNavigate();

  // Expiration Logic
  let expirationConfig = null;
  if (user?.subscription && user.subscription.plan !== 'free') {
    const isCanceled = user.subscription.cancel_at_period_end;
    const isPastDue = user.subscription.status === 'past_due';
    const end = user.subscription.currentPeriodEnd;
    const endMs = end ? new Date(end).getTime() : 0;
    const nowMs = Date.now();
    const timeDiff = endMs - nowMs;
    const daysRemaining = Math.ceil(timeDiff / (1000 * 60 * 60 * 24));
    const isExpired = isPastDue || (end && timeDiff <= 0);

    if (isExpired) {
      expirationConfig = {
        bg: isDark ? 'bg-rose-500/10' : 'bg-rose-50', border: isDark ? 'border-rose-500/20' : 'border-rose-200',
        text: isDark ? 'text-rose-300' : 'text-rose-800', icon: 'text-rose-500', btn: 'bg-rose-600 hover:bg-rose-700 text-white',
        title: 'Plan Expired!', desc: 'Workspaces disabled.', btnText: 'Renew Now', iconType: 'alert'
      };
    } else if (isCanceled) {
      expirationConfig = {
        bg: isDark ? 'bg-amber-500/10' : 'bg-amber-50', border: isDark ? 'border-amber-500/20' : 'border-amber-200',
        text: isDark ? 'text-amber-300' : 'text-amber-800', icon: 'text-amber-500', btn: 'bg-amber-500 hover:bg-amber-600 text-white',
        title: `Cancels in ${daysRemaining}d`, desc: 'Your plan is cancelling.', btnText: 'Renew', iconType: 'alert'
      };
    } else if (daysRemaining <= 3) {
      expirationConfig = {
        bg: isDark ? 'bg-red-500/10' : 'bg-red-50', border: isDark ? 'border-red-500/20' : 'border-red-200',
        text: isDark ? 'text-red-300' : 'text-red-800', icon: 'text-red-500', btn: 'bg-red-600 hover:bg-red-700 text-white',
        title: daysRemaining <= 1 ? 'Expires Today!' : `Expires in ${daysRemaining}d`, desc: 'Update billing now.', btnText: 'Billing', iconType: 'alert'
      };
    } else if (daysRemaining <= 7) {
      expirationConfig = {
        bg: isDark ? 'bg-orange-500/10' : 'bg-orange-50', border: isDark ? 'border-orange-500/20' : 'border-orange-200',
        text: isDark ? 'text-orange-300' : 'text-orange-800', icon: 'text-orange-500', btn: 'bg-orange-500 hover:bg-orange-600 text-white',
        title: `Expires in ${daysRemaining}d`, desc: 'Renew to keep agents running.', btnText: 'Billing', iconType: 'info'
      };
    }
  }

  // Quota Logic
  const usedMessages = user?.usage?.messagesThisMonth || 0;
  const limitMessages = user?.subscription?.messageLimit || 1000;
  const usagePercent = Math.min((usedMessages / Math.max(limitMessages, 1)) * 100, 100);
  const isNearLimit = usagePercent > 80;
  const isOverLimit = usagePercent >= 100;
  
  const quotaConfig = {
    bg: isDark ? 'bg-[#1f2937]/50' : 'bg-white',
    border: isDark ? 'border-white/5' : 'border-slate-200',
    progressBg: isOverLimit ? 'bg-rose-500' : isNearLimit ? 'bg-amber-500' : 'bg-[#FF6A00]',
    progressTrack: isDark ? 'bg-slate-800' : 'bg-slate-100',
    text: isDark ? 'text-slate-300' : 'text-slate-600'
  };

  if (!user) return null;

  if (isSidebarCollapsed) {
    const iconColor = expirationConfig ? expirationConfig.icon : (isOverLimit ? "text-rose-500" : isNearLimit ? "text-amber-500" : "text-slate-400");
    return (
      <div className="px-3 pb-4 flex justify-center">
        <button onClick={() => navigate('/app/billing')} className={`p-2.5 rounded-xl transition-colors ${expirationConfig ? expirationConfig.bg : (isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-slate-100 hover:bg-slate-200')} ${iconColor}`} title="Limits & Billing">
          {expirationConfig ? <AlertTriangle size={18} /> : <Zap size={18} />}
        </button>
      </div>
    );
  }

  return (
    <div className="px-3 pb-4 space-y-2.5">
      {expirationConfig && (
        <div className={`p-3 rounded-2xl border flex flex-col gap-2 ${expirationConfig.bg} ${expirationConfig.border}`}>
          <div className="flex items-start gap-2">
            {expirationConfig.iconType === 'alert' ? (
              <AlertTriangle size={16} className={`shrink-0 mt-0.5 ${expirationConfig.icon}`} />
            ) : (
              <Info size={16} className={`shrink-0 mt-0.5 ${expirationConfig.icon}`} />
            )}
            <div className="min-w-0">
              <h4 className={`text-xs font-bold ${expirationConfig.icon}`}>{expirationConfig.title}</h4>
              <p className={`text-[11px] mt-0.5 leading-snug ${expirationConfig.text}`}>
                {expirationConfig.desc}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/app/billing')}
            className={`w-full py-1.5 rounded-lg text-[11px] font-bold transition-colors ${expirationConfig.btn}`}
          >
            {expirationConfig.btnText}
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => navigate('/app/billing')}
        className={`w-full text-left p-3 rounded-2xl border flex flex-col gap-2 ${quotaConfig.bg} ${quotaConfig.border} hover:border-[#FF6A00]/40 transition-colors`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Zap size={14} className={`shrink-0 ${isOverLimit ? 'text-rose-500' : isNearLimit ? 'text-amber-500' : 'text-[#FF6A00]'}`} />
            <span className={`text-xs font-semibold truncate ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>Messages</span>
          </div>
          <span className={`text-[11px] font-semibold tabular-nums shrink-0 ${quotaConfig.text}`}>
            {usedMessages.toLocaleString()} / {limitMessages.toLocaleString()}
          </span>
        </div>
        <div className={`w-full h-1.5 rounded-full overflow-hidden ${quotaConfig.progressTrack}`}>
          <div className={`h-full rounded-full ${quotaConfig.progressBg} transition-all duration-300`} style={{ width: `${usagePercent}%` }} />
        </div>
        <p className={`text-[11px] font-medium tabular-nums ${isOverLimit ? 'text-rose-500' : quotaConfig.text}`}>
          {isOverLimit ? 'Quota exceeded — upgrade plan' : `${(100 - usagePercent).toFixed(1)}% remaining`}
        </p>
      </button>
    </div>
  );
};

export default function DashboardLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState({ Telegram: false });
  const [collapsedFlyout, setCollapsedFlyout] = useState(null);
  const [theme, setTheme] = useState("dark");
  const [socialConnectedCount, setSocialConnectedCount] = useState(0);
  const [onboardingStatus, setOnboardingStatus] = useState({ isCompleted: true, hasIntegration: false, hasAgent: false });
  const [isOnboardingLoading, setIsOnboardingLoading] = useState(true);
  
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    const stored = localStorage.getItem("sidebar-collapsed");
    return stored !== null ? stored === "true" : false;
  });

  useEffect(() => {
    localStorage.setItem("sidebar-collapsed", String(isSidebarCollapsed));
    if (!isSidebarCollapsed) setCollapsedFlyout(null);
  }, [isSidebarCollapsed]);

  const [navStyle, setNavStyle] = useState(() => {
    return localStorage.getItem("nav-style") === "radial" ? "radial" : "sidebar";
  });

  useEffect(() => {
    localStorage.setItem("nav-style", navStyle);
  }, [navStyle]);

  const toggleNavStyle = useCallback(() => {
    setNavStyle((prev) => (prev === "radial" ? "sidebar" : "radial"));
  }, []);

  const notifRef = useRef(null);
  const mobileNotifRef = useRef(null);
  const userMenuRef = useRef(null);
  const mobileUserMenuRef = useRef(null);
  const quickActionRef = useRef(null);
  const flyoutRef = useRef(null);
  const { user, logout, fetchUser } = useAuthStore();
  const { currentOrganization, organizations, addOrganization, setCurrentOrganization: setGlobalCurrentOrg } = useOrganizationStore();
  const { branding, fetchBranding } = useBrandingStore();
  const navigate = useNavigate();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const [hideMobileNav, setHideMobileNav] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState(0);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Auto-expand Telegram group when browsing any /app/telegram/* route
  useEffect(() => {
    if (location.pathname.startsWith('/app/telegram')) {
      setExpandedGroups((prev) => (prev.Telegram ? prev : { ...prev, Telegram: true }));
    }
  }, [location.pathname]);

  useEffect(() => {
    const handleNavToggle = (e) => {
      if (typeof e.detail?.hide === 'boolean') {
        setHideMobileNav(e.detail.hide);
      }
    };
    window.addEventListener('graxion-toggle-mobile-nav', handleNavToggle);
    return () => window.removeEventListener('graxion-toggle-mobile-nav', handleNavToggle);
  }, []);
  
  // Dynamically fetch fresh branding/sidebar settings every time dashboard loads
  useEffect(() => {
    fetchBranding().catch(() => {});
  }, [fetchBranding]);

  // Refresh user profile/usage at most once every 60s on workspace/mount changes instead of every route click
  const lastUserFetchRef = useRef(0);
  useEffect(() => {
    const now = Date.now();
    if (now - lastUserFetchRef.current < 60000) return;
    lastUserFetchRef.current = now;
    fetchUser().catch(() => {});
  }, [fetchUser, currentOrganization?._id]);

  const toggleLanguage = () => {
    const newLang = i18n.language === 'en' ? 'hi' : 'en';
    i18n.changeLanguage(newLang);
    localStorage.setItem('language', newLang);
  };

  useEffect(() => {
    if (location.pathname.includes("/social-hub")) {
      socialHubAPI.getAccounts().then((res) => {
        const data = Array.isArray(res.data?.data) ? res.data.data : [];
        const filteredData = data.filter(acc => acc.platform !== 'whatsapp' && acc.platform !== 'telegram');
        setSocialConnectedCount(filteredData.length);
      }).catch(() => {});
    }
  }, [location.pathname]);

  const { notifications, unreadCount, setFromAPI, addNotification, markRead, markAllRead } = useNotificationStore();

  // Automatically resync all server-driven layout sections & active page after backend wakes from sleep
  useEffect(() => {
    return onServerReconnected(() => {
      lastUserFetchRef.current = Date.now();
      fetchBranding().catch(() => {});
      fetchUser().catch(() => {});

      const hasToken = Boolean(localStorage.getItem("authToken"));
      if (hasToken || useAuthStore.getState().isAuthenticated) {
        authAPI.getOnboardingStatus().then((res) => {
          if (res.data?.data) setOnboardingStatus(res.data.data);
        }).catch(() => {});

        notificationAPI.getAll().then((res) => {
          if (res?.data?.data) setFromAPI(res.data.data);
        }).catch(() => {});

        const orgState = useOrganizationStore.getState();
        if (!orgState.currentOrganization || orgState.organizations.length === 0) {
          organizationAPI.getAll().then((res) => {
            const orgs = res.data?.data?.organizations || [];
            if (orgs.length > 0) {
              orgState.setOrganizations(orgs);
              if (!orgState.currentOrganization) {
                orgState.setCurrentOrganization(orgs[0]);
              }
            }
          }).catch(() => {});
        }
      }

      const path = window.location.pathname;
      const selfSyncsInPlace =
        path.startsWith('/app/conversations') || path === '/app/dashboard' || path === '/app';
      if (!selfSyncsInPlace) {
        setRecoveryKey((k) => k + 1);
      }
    });
  }, [fetchBranding, fetchUser, setFromAPI]);

  useEffect(() => {
    const hasToken = Boolean(localStorage.getItem("authToken"));
    if (!user && !hasToken) {
      setIsOnboardingLoading(false);
      return;
    }
    const checkOnboarding = async () => {
      try {
        const res = await authAPI.getOnboardingStatus();
        if (res.data?.data) {
          setOnboardingStatus(res.data.data);
        }
      } catch (err) {
        if (err?.response?.status !== 401) {
          console.error('Failed to fetch onboarding status', err);
        }
      } finally {
        setIsOnboardingLoading(false);
      }
    };
    checkOnboarding();
  }, [currentOrganization?._id, user?._id]);

  useEffect(() => {
    const storedTheme = localStorage.getItem("app-theme");
    if (storedTheme === "light" || storedTheme === "dark") setTheme(storedTheme);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
      document.documentElement.classList.remove("light");
    } else {
      document.documentElement.classList.remove("dark");
      document.documentElement.classList.add("light");
    }
    localStorage.setItem("app-theme", theme);
    window.dispatchEvent(new CustomEvent("app-theme-change", { detail: { theme } }));
  }, [theme]);

  useEffect(() => {
    const syncTheme = (e) => {
      const next = e?.detail?.theme || localStorage.getItem("app-theme");
      if (next === "light" || next === "dark") {
        setTheme((prev) => (prev === next ? prev : next));
      }
    };
    window.addEventListener("app-theme-change", syncTheme);
    return () => window.removeEventListener("app-theme-change", syncTheme);
  }, []);

  const [isAutoCreating, setIsAutoCreating] = useState(false);
  useEffect(() => {
    const handleAutoCreate = async () => {
      if (organizations.length === 0 && !currentOrganization && !isAutoCreating) {
        setIsAutoCreating(true);
        try {
          const res = await organizationAPI.getAll();
          const orgs = res.data?.data?.organizations || [];
          if (orgs.length === 0) {
            toast.loading('Setting up your workspace...', { id: 'org-setup' });
            const createRes = await organizationAPI.create({ name: `${user?.name || 'My'}'s Workspace` });
            const newOrg = createRes.data?.data?.organization;
            if (newOrg) {
              addOrganization(newOrg);
              setGlobalCurrentOrg(newOrg);
              toast.success('Workspace created successfully!', { id: 'org-setup' });
            }
          } else {
            setGlobalCurrentOrg(orgs[0]);
          }
        } catch (err) {
          toast.dismiss('org-setup');
        } finally {
          setIsAutoCreating(false);
        }
      }
    };
    if (user && !currentOrganization) handleAutoCreate();
  }, [organizations, currentOrganization, user, addOrganization, setGlobalCurrentOrg, isAutoCreating]);

  const isDark = theme === "dark";

  const handleLogout = async () => {
    setUserMenuOpen(false);
    await logout();
    toast.success("Logged out successfully");
    navigate("/login");
  };

  const plan = user?.subscription?.plan || "free";
  const usedMessages = user?.usage?.messagesThisMonth || 0;
  const limitMessages = user?.subscription?.messageLimit || 100;
  const usagePercent = Math.min((usedMessages / limitMessages) * 100, 100);

  const isItemGloballyDisabled = useCallback((label) => {
    if (!branding?.sidebar_settings) return false;
    const toggleKey = SIDEBAR_SETTING_KEYS[label];
    return Boolean(toggleKey && branding.sidebar_settings[toggleKey] === false);
  }, [branding]);

  let currentRole = "viewer";
  if (currentOrganization) {
    const ownerId = currentOrganization.owner?._id || currentOrganization.owner;
    if (ownerId && user?._id && String(ownerId) === String(user._id)) {
      currentRole = "owner";
    } else {
      const member = currentOrganization.members?.find(
        (m) => String(m.user?._id || m.user) === String(user?._id)
      );
      if (member?.role) {
        currentRole = member.role;
      } else if (currentOrganization.role && ROLE_LEVELS[currentOrganization.role]) {
        currentRole = currentOrganization.role;
      }
    }
  }

  const canAccessRole = useCallback((item) => {
    if (item.systemAdminOnly && user?.role !== 'admin' && user?.role !== 'superadmin') {
      return false;
    }
    if (item.minRole === 'sales_partner') {
      return user?.role === 'sales_partner' || user?.role === 'admin' || user?.role === 'superadmin';
    }
    const requiredLevel = ROLE_LEVELS[item.minRole] || 1;
    const userLevel = ROLE_LEVELS[currentRole] || 1;
    return userLevel >= requiredLevel;
  }, [user?.role, currentRole]);

  const filteredGroups = useMemo(() => {
    return SIDEBAR_GROUPS.map(group => {
      const visibleItems = group.items
        .map(item => {
          const disabled = isItemGloballyDisabled(item.label);
          if (item.children) {
            const visibleChildren = item.children
              .map(child => ({ ...child, isGloballyDisabled: isItemGloballyDisabled(child.label) }))
              .filter(child => !child.isGloballyDisabled && canAccessRole(child));
            return { ...item, isGloballyDisabled: disabled, children: visibleChildren };
          }
          return { ...item, isGloballyDisabled: disabled };
        })
        .filter(item => {
          if (item.isGloballyDisabled) return false;
          if (!canAccessRole(item)) return false;
          if (item.children && item.children.length === 0) return false;
          return true;
        });

      return { ...group, items: visibleItems };
    }).filter(group => group.items.length > 0);
  }, [isItemGloballyDisabled, canAccessRole]);

  // Route Blocking for Disabled or Unauthorized Sections
  useEffect(() => {
    const currentPath = location.pathname;
    let isDisabled = false;
    let isUnauthorized = false;
    const canCheckRoles = Boolean(user && currentOrganization);

    SIDEBAR_GROUPS.forEach((group) => {
      group.items.forEach((item) => {
        const matchesItem =
          currentPath === item.to ||
          currentPath.startsWith(`${item.to}/`) ||
          Boolean(item.matchPrefix && currentPath.startsWith(item.matchPrefix));

        if (item.children) {
          const matchedChild = item.children.find(
            (child) => currentPath === child.to || currentPath.startsWith(`${child.to}/`)
          );
          if (matchedChild) {
            if (isItemGloballyDisabled(item.label) || isItemGloballyDisabled(matchedChild.label)) {
              isDisabled = true;
            } else if (canCheckRoles && !canAccessRole(matchedChild)) {
              isUnauthorized = true;
            }
            return;
          }
        }

        if (matchesItem) {
          if (isItemGloballyDisabled(item.label)) {
            isDisabled = true;
          } else if (canCheckRoles && !canAccessRole(item)) {
            isUnauthorized = true;
          }
        }
      });
    });

    if (isDisabled) {
      toast.error("This section is currently disabled");
      navigate('/app/dashboard', { replace: true });
    } else if (isUnauthorized && currentPath !== '/app/dashboard') {
      toast.error("You don't have permission to access that section");
      navigate('/app/dashboard', { replace: true });
    }
  }, [location.pathname, isItemGloballyDisabled, canAccessRole, user, currentOrganization, navigate]);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await notificationAPI.getAll();
        setFromAPI(res.data.data);
      } catch {}
    };
    load();
  }, [setFromAPI]);

  useEffect(() => {
    const socket = getSocket();

    const handleNewNotification = (notif) => {
      addNotification(notif);
      toast(notif.title, { icon: notif.type === "human_handoff" ? "!" : "•", duration: 3500, style: { fontSize: "13px" } });
    };

    socket.on("new_notification", handleNewNotification);
    
    return () => {
      socket.off("new_notification", handleNewNotification);
    };
  }, [addNotification]);

  useEffect(() => {
    const handleOutside = (e) => {
      const inDesktopNotif = notifRef.current && notifRef.current.contains(e.target);
      const inMobileNotif = mobileNotifRef.current && mobileNotifRef.current.contains(e.target);
      if (!inDesktopNotif && !inMobileNotif) setNotifOpen(false);
      const inDesktopUserMenu = userMenuRef.current && userMenuRef.current.contains(e.target);
      const inMobileUserMenu = mobileUserMenuRef.current && mobileUserMenuRef.current.contains(e.target);
      if (!inDesktopUserMenu && !inMobileUserMenu) setUserMenuOpen(false);
      if (quickActionRef.current && !quickActionRef.current.contains(e.target)) setQuickActionOpen(false);
      if (flyoutRef.current && !flyoutRef.current.contains(e.target)) setCollapsedFlyout(null);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const handleNotifNavigate = useCallback(async (notif) => {
    markRead(notif.id);
    if (notif.conversationId) notificationAPI.markRead([notif.conversationId]).catch(() => {});
    setNotifOpen(false);
    if (notif.url && typeof notif.url === 'string' && notif.url.startsWith('/app/')) {
      navigate(notif.url);
    } else if (notif.type === 'form_submission' || notif.source === 'form_bot') {
      navigate('/app/telegram/form-bot?tab=submissions');
    } else if (notif.conversationId) {
      navigate(`/app/conversations?conv=${notif.conversationId}`);
    } else {
      navigate('/app/conversations');
    }
  }, [markRead, navigate]);

  const handleMarkAllRead = useCallback(async () => {
    markAllRead();
    try { await notificationAPI.markAllRead(); } catch {}
  }, [markAllRead]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleNavigate = useCallback((path) => {
    navigate(path);
  }, [navigate]);

  const handleOpenSearch = useCallback(() => {
    setCommandOpen(true);
  }, []);

  const handleCloseSearch = useCallback(() => {
    setCommandOpen(false);
  }, []);

  const unread = useMemo(() => notifications.filter((n) => !n.read), [notifications]);
  const read = useMemo(() => notifications.filter((n) => n.read), [notifications]);

  // Flattened nav list for Command Palette & Radial Orb (memoized to prevent orb/palette re-renders)
  const analyticsDisabled = isItemGloballyDisabled("Analytics");
  const commandNavItems = useMemo(() => [
    ...filteredGroups.flatMap((group) =>
      group.items.flatMap((item) => {
        if (item.children && item.children.length > 0) {
          return item.children.map((child) => ({
            ...child,
            groupTitle: group.title,
            parentLabel: item.label,
            displayLabel: `${item.label} · ${child.label}`,
          }));
        }
        return [{ ...item, groupTitle: group.title }];
      })
    ),
    ...(analyticsDisabled ? [] : PLATFORM_ANALYTICS_ITEMS),
  ], [filteredGroups, analyticsDisabled]);

  // Compute contextual breadcrumb & title for both mobile and desktop headers
  let activeBreadcrumb = { parent: null, title: "Workspace" };
  for (const group of filteredGroups) {
    for (const item of group.items) {
      if (item.children) {
        const matchedChild = item.children.find((child) => location.pathname.startsWith(child.to));
        if (matchedChild) {
          activeBreadcrumb = { parent: item.label, title: matchedChild.label };
          break;
        }
      }
      if (
        location.pathname === item.to ||
        (item.matchPrefix && location.pathname.startsWith(item.matchPrefix)) ||
        location.pathname.startsWith(`${item.to}/`)
      ) {
        if (item.matchPrefix === '/app/automation') {
          const seg = location.pathname.split('/')[3] || 'instagram';
          const platformNames = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn' };
          activeBreadcrumb = { parent: item.label, title: platformNames[seg] || 'Instagram' };
        } else {
          activeBreadcrumb = { parent: null, title: item.label };
        }
        break;
      }
    }
    if (activeBreadcrumb.title !== "Workspace") break;
  }

  if (activeBreadcrumb.title === "Workspace") {
    const matchedPlatform = PLATFORM_ANALYTICS_ITEMS.find(
      (p) => location.pathname === p.to || location.pathname.startsWith(`${p.to}/`)
    );
    if (matchedPlatform) {
      activeBreadcrumb = { parent: matchedPlatform.parentLabel, title: matchedPlatform.label };
    }
  }

  const getNavLabel = (label) => t(`nav.${label.toLowerCase().replace(/\s+/g, '')}`, label);

  const canSeeFormBot = commandNavItems.some((item) => item.to === '/app/telegram/form-bot');
  const canSeeCustomers = commandNavItems.some((item) => item.to === '/app/contacts');
  const canSeeSocialHub = commandNavItems.some((item) => item.to === '/app/social-hub');

  const renderNotificationDropdown = (mobile = false) => (
    <div
      className={`${
        mobile
          ? 'fixed left-3 right-3 top-14 max-h-[70vh]'
          : 'absolute right-0 top-12 w-[380px] max-h-[500px]'
      } rounded-2xl border z-50 flex flex-col overflow-hidden shadow-2xl animate-in slide-in-from-top-2 ${
        isDark
          ? "bg-[#1f2937] border-white/10 shadow-black/50"
          : "bg-white border-slate-200 shadow-slate-200/60"
      }`}
    >
      <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? "border-white/10" : "border-slate-100"}`}>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sm">Notifications</span>
          {unreadCount > 0 && (
            <span className="text-[11px] font-semibold text-[#FF6A00] tabular-nums">
              · {unreadCount} new
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button onClick={handleMarkAllRead} className="text-[11px] text-[#FF6A00] font-semibold hover:underline">
            Mark all read
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto">
        {notifications.length === 0 ? (
          <div className={`flex flex-col items-center justify-center py-12 ${isDark ? "text-slate-500" : "text-slate-400"}`}>
            <Bell size={28} className="mb-2.5 opacity-30" />
            <p className="text-sm font-medium">You're all caught up!</p>
          </div>
        ) : (
          <>
            {unread.length > 0 && <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-slate-500">New</p>}
            {unread.map((n) => <NotificationItem key={n.id} notif={n} onNavigate={handleNotifNavigate} isDark={isDark} />)}
            {read.length > 0 && <p className="px-4 pt-3 pb-1 text-[11px] font-semibold text-slate-500">Earlier</p>}
            {read.map((n) => <NotificationItem key={n.id} notif={n} onNavigate={handleNotifNavigate} isDark={isDark} />)}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className={`flex h-screen overflow-hidden transition-colors duration-300 ${isDark ? "bg-[#0b101e] text-slate-100" : "bg-slate-50 text-slate-900"}`}>
      {sidebarOpen && <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-30 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <aside
        className={`fixed ${navStyle === "radial" ? "lg:hidden" : "lg:relative"} inset-y-0 left-0 z-40 transform transition-[transform,width] duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] flex flex-col ${
          isSidebarCollapsed ? "w-[80px]" : "w-72"
        } ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"} ${
          isDark ? "bg-[#111827]/95 border-r border-white/5 lg:backdrop-blur-md" : "bg-white/95 border-r border-slate-200/80 lg:backdrop-blur-md"
        }`}
      >
        <button
          type="button"
          onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`hidden lg:flex absolute -right-3 top-8 items-center justify-center w-6 h-6 rounded-full shadow-sm z-50 transition-colors duration-200 border ${
            isDark ? "bg-[#1f2937] border-white/10 text-slate-300 hover:text-white" : "bg-white border-slate-200 text-slate-500 hover:text-slate-900"
          }`}
        >
          {isSidebarCollapsed ? <ChevronRight size={14} strokeWidth={3} /> : <ChevronLeft size={14} strokeWidth={3} />}
        </button>

        <div className="h-full flex flex-col">
          <div className={`p-5 border-b transition-colors ${isDark ? "border-white/5" : "border-slate-100"}`}>
            <div className="flex items-center justify-between w-full">
              <div className={`flex items-center min-w-0 ${isSidebarCollapsed ? 'justify-center w-full' : 'gap-3'}`}>
                <img decoding="async" src="https://res.cloudinary.com/dh6uiegxw/image/upload/f_auto,q_auto,w_280/v1784957805/social_hub/qth6s6bzkoawy0q1qprl.png" alt="Graxion Flow Logo" className={`h-9 object-contain rounded-lg transition-all ${isSidebarCollapsed ? 'w-8' : 'w-auto max-w-[140px]'}`} />
                {!isSidebarCollapsed && (
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400 font-semibold">Workspace</p>
                    <p className="font-semibold text-sm truncate tracking-tight">{branding.branding_site_name}</p>
                  </div>
                )}
              </div>
              {!isSidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Close menu"
                  title="Close menu"
                  className={`lg:hidden p-2 rounded-lg ${isDark ? "hover:bg-white/10 text-slate-300" : "hover:bg-slate-100 text-slate-600"}`}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </div>

          <div className="px-3 pt-4 pb-2">
            {!isSidebarCollapsed ? (
              <OrganizationSwitcher isDark={isDark} primaryColor="#FF6A00" />
            ) : (
              <div className="flex justify-center">
                <div className="w-10 h-10 rounded-xl bg-[#FF6A00]/10 text-[#FF6A00] flex items-center justify-center font-bold border border-[#FF6A00]/20" title="Current Workspace">
                  {branding.branding_site_name?.[0]?.toUpperCase() || 'W'}
                </div>
              </div>
            )}
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-5 custom-scrollbar pb-8">
            {filteredGroups.map((group, idx) => (
              <div key={idx} className="space-y-0.5">
                {!isSidebarCollapsed && (
                  <p className="px-3 mb-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    {group.title}
                  </p>
                )}
                {group.items.map(({ to, matchPrefix, icon: Icon, label, children }) => {
                  const hasChildren = Array.isArray(children) && children.length > 0;
                  const isParentActive = matchPrefix
                    ? location.pathname.startsWith(matchPrefix)
                    : location.pathname.startsWith(to);

                  if (hasChildren) {
                    const isExpanded = Boolean(expandedGroups[label]);
                    return (
                      <div key={to} className="relative" ref={isSidebarCollapsed && collapsedFlyout === label ? flyoutRef : undefined}>
                        <button
                          type="button"
                          onClick={() => {
                            if (isSidebarCollapsed) {
                              setCollapsedFlyout((prev) => (prev === label ? null : label));
                            } else {
                              setExpandedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
                            }
                          }}
                          title={isSidebarCollapsed ? getNavLabel(label) : undefined}
                          aria-expanded={isSidebarCollapsed ? collapsedFlyout === label : isExpanded}
                          className={`w-full flex items-center ${isSidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3.5'} py-2.5 rounded-xl text-[13.5px] font-medium transition-colors duration-150 ${
                            isParentActive
                              ? 'bg-[#FF6A00]/10 text-[#FF6A00] font-semibold'
                              : isDark
                              ? 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                          }`}
                        >
                          <span className={`flex items-center ${isSidebarCollapsed ? 'justify-center' : 'gap-3 min-w-0'}`}>
                            <Icon size={18} className={isParentActive ? 'text-[#FF6A00]' : 'text-inherit'} />
                            {!isSidebarCollapsed && <span className="truncate">{getNavLabel(label)}</span>}
                          </span>
                          {!isSidebarCollapsed && (
                            <ChevronDown
                              size={15}
                              className={`shrink-0 transition-transform duration-150 ${isExpanded ? 'rotate-180' : ''}`}
                            />
                          )}
                        </button>

                        {!isSidebarCollapsed && isExpanded && (
                          <div className={`mt-0.5 ml-5 pl-3 space-y-0.5 border-l ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
                            {children.map((child) => {
                              const ChildIcon = child.icon;
                              return (
                                <NavLink
                                  key={child.to}
                                  to={child.to}
                                  onMouseEnter={() => prefetchRoute(child.to)}
                                  onTouchStart={() => prefetchRoute(child.to)}
                                  onFocus={() => prefetchRoute(child.to)}
                                  onClick={() => setSidebarOpen(false)}
                                  className={({ isActive }) =>
                                    `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 ${
                                      isActive
                                        ? 'bg-[#FF6A00]/12 text-[#FF6A00] font-semibold'
                                        : isDark
                                        ? 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                                    }`
                                  }
                                >
                                  {({ isActive }) => (
                                    <>
                                      <ChildIcon size={15} className={isActive ? 'text-[#FF6A00] shrink-0' : 'text-inherit shrink-0'} />
                                      <span className="truncate">{getNavLabel(child.label)}</span>
                                    </>
                                  )}
                                </NavLink>
                              );
                            })}
                          </div>
                        )}

                        {isSidebarCollapsed && collapsedFlyout === label && (
                          <div
                            className={`hidden lg:block absolute left-full top-0 ml-2 w-48 rounded-xl border p-1.5 z-50 shadow-xl ${
                              isDark ? 'bg-[#1f2937] border-white/10 shadow-black/50' : 'bg-white border-slate-200 shadow-slate-900/10'
                            }`}
                          >
                            <p className={`px-2.5 py-1 text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {getNavLabel(label)}
                            </p>
                            {children.map((child) => {
                              const ChildIcon = child.icon;
                              return (
                                <NavLink
                                  key={child.to}
                                  to={child.to}
                                  onMouseEnter={() => prefetchRoute(child.to)}
                                  onTouchStart={() => prefetchRoute(child.to)}
                                  onFocus={() => prefetchRoute(child.to)}
                                  onClick={() => setCollapsedFlyout(null)}
                                  className={({ isActive }) =>
                                    `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                                      isActive
                                        ? 'bg-[#FF6A00]/12 text-[#FF6A00] font-semibold'
                                        : isDark
                                        ? 'text-slate-300 hover:bg-white/5'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    }`
                                  }
                                >
                                  <ChildIcon size={15} />
                                  <span className="truncate">{getNavLabel(child.label)}</span>
                                </NavLink>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <NavLink
                      key={to}
                      to={to}
                      onMouseEnter={() => prefetchRoute(to)}
                      onTouchStart={() => prefetchRoute(to)}
                      onFocus={() => prefetchRoute(to)}
                      onClick={() => setSidebarOpen(false)}
                      title={isSidebarCollapsed ? getNavLabel(label) : undefined}
                      className={({ isActive }) => {
                        const active = isActive || Boolean(matchPrefix && location.pathname.startsWith(matchPrefix));
                        return `group relative flex items-center ${isSidebarCollapsed ? 'justify-center px-0' : 'gap-3 px-3.5'} py-2.5 rounded-xl text-[13.5px] font-medium transition-colors duration-150 ${
                          active
                            ? "bg-[#FF6A00]/10 text-[#FF6A00] font-semibold"
                            : isDark
                            ? "text-slate-400 hover:text-slate-100 hover:bg-white/5"
                            : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80"
                        }`;
                      }}
                    >
                      {({ isActive }) => {
                        const active = isActive || Boolean(matchPrefix && location.pathname.startsWith(matchPrefix));
                        return (
                          <>
                            <Icon size={18} className={active ? "text-[#FF6A00] shrink-0" : "text-inherit shrink-0"} />
                            {!isSidebarCollapsed && (
                              <span className="truncate">{getNavLabel(label)}</span>
                            )}
                          </>
                        );
                      }}
                    </NavLink>
                  );
                })}
              </div>
            ))}
          </nav>
          
          <SidebarStatusWidget user={user} isDark={isDark} isSidebarCollapsed={isSidebarCollapsed} />
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Mobile Top Header (Visible on screens < 640px) */}
        <header className={`sm:hidden sticky top-0 z-30 px-3 py-2 border-b transition-colors flex items-center justify-between gap-2 ${
          isDark ? "bg-[#0b101e] border-white/10" : "bg-white border-slate-200/90"
        }`}>
          {/* Left: Menu + Contextual Page Title */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className={`p-2 rounded-xl transition-colors shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center ${isDark ? "hover:bg-white/10 text-slate-300" : "hover:bg-slate-100 text-slate-700"}`}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
            <div className="min-w-0">
              {activeBreadcrumb.parent && (
                <p className={`text-[11px] font-medium leading-tight truncate ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                  {getNavLabel(activeBreadcrumb.parent)}
                </p>
              )}
              <h1 className="text-[14px] font-semibold leading-tight truncate">
                {getNavLabel(activeBreadcrumb.title)}
              </h1>
            </div>
          </div>

          {/* Right: Quick Search + Notifications + User Avatar */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className={`p-2 rounded-xl transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center ${
                isDark ? "text-slate-300 hover:bg-white/10" : "text-slate-600 hover:bg-slate-100"
              }`}
              aria-label="Quick search"
            >
              <Search size={18} />
            </button>

            <div className="relative" ref={mobileNotifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className={`relative p-2 rounded-xl transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center ${
                  isDark ? "text-slate-300 hover:bg-white/10" : "text-slate-600 hover:bg-slate-100"
                }`}
                aria-label="Notifications"
                aria-expanded={notifOpen}
              >
                <Bell size={18} className={unreadCount > 0 ? "text-[#FF6A00]" : ""} />
                {unreadCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 bg-[#FF6A00] text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && renderNotificationDropdown(true)}
            </div>

            <div className="relative" ref={mobileUserMenuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                className="p-1 rounded-xl transition-all min-w-[40px] min-h-[40px] flex items-center justify-center"
                aria-label="User profile"
                aria-expanded={userMenuOpen}
              >
                {user?.avatar ? (
                  <img loading="lazy" decoding="async" src={user.avatar} alt={user.name} className="w-7 h-7 rounded-lg object-cover" />
                ) : (
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#FF6A00] to-[#FF4500] text-white flex items-center justify-center text-xs font-bold">
                    {user?.name?.[0]?.toUpperCase() || 'U'}
                  </div>
                )}
              </button>
              {userMenuOpen && (
                <div className={`absolute right-0 top-11 w-60 rounded-2xl border p-1 z-50 shadow-2xl animate-in slide-in-from-top-2 ${isDark ? "bg-[#1f2937] border-white/10 shadow-black/50" : "bg-white border-slate-200 shadow-slate-200/60"}`}>
                  <div className="px-3 py-3 mb-1 bg-black/5 dark:bg-white/5 rounded-xl mx-1 mt-1">
                    <p className="text-sm font-bold truncate">{user?.name}</p>
                    <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                  </div>
                  <div className="space-y-0.5 mt-1 px-1">
                    {(user?.role === 'sales_partner' || user?.role === 'admin' || user?.role === 'superadmin') && (
                      <button onClick={() => { setUserMenuOpen(false); navigate("/app/partner-dashboard"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-emerald-500 font-medium rounded-lg ${isDark ? "hover:bg-white/5" : "hover:bg-slate-50"}`}>
                        <DollarSign size={16} /> Partner Panel
                      </button>
                    )}
                    <button onClick={() => { setUserMenuOpen(false); navigate("/app/team"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-300" : "hover:bg-slate-50 text-slate-700"}`}>
                      <Users size={16} /> Team Access
                    </button>
                    <button onClick={() => { setUserMenuOpen(false); navigate("/app/settings"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-300" : "hover:bg-slate-50 text-slate-700"}`}>
                      <Settings size={16} /> Settings
                    </button>
                  </div>
                  {organizations.length > 1 && (
                    <div className={`px-2 py-2 mt-1 border-t ${isDark ? "border-white/10" : "border-slate-100"}`}>
                      <p className="px-2 pb-1 text-[11px] font-semibold text-slate-400">Workspace</p>
                      <div className="max-h-32 overflow-y-auto space-y-0.5">
                        {organizations.map((org) => {
                          const isCurrent = org._id === currentOrganization?._id;
                          return (
                            <button
                              key={org._id}
                              type="button"
                              onClick={() => {
                                setGlobalCurrentOrg(org);
                                setUserMenuOpen(false);
                                toast.success(`Switched to ${org.name}`);
                              }}
                              className={`flex items-center justify-between gap-2 w-full px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                                isCurrent
                                  ? "bg-[#FF6A00]/12 text-[#FF6A00]"
                                  : isDark
                                  ? "text-slate-300 hover:bg-white/5"
                                  : "text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <span className="truncate">{org.name}</span>
                              {isCurrent && <CheckCheck size={13} className="shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className={`mt-1 pt-1 border-t px-1 ${isDark ? "border-white/10" : "border-slate-100"}`}>
                    <button onClick={handleLogout} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-semibold text-rose-500 rounded-lg ${isDark ? "hover:bg-rose-500/10" : "hover:bg-rose-50"}`}>
                      <LogOut size={16} /> Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <header className={`hidden sm:block relative z-30 px-4 lg:px-6 py-2.5 border-b backdrop-blur-md transition-colors ${isDark ? "bg-[#0b101e]/90 border-white/5" : "bg-white/90 border-slate-200/80"}`}>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={() => setSidebarOpen(true)} className={`lg:hidden p-2 rounded-xl transition-colors shrink-0 ${isDark ? "hover:bg-white/10" : "hover:bg-slate-100"}`} aria-label="Open menu">
                <Menu size={20} />
              </button>
              {navStyle === "radial" && (
                <button
                  type="button"
                  onClick={toggleNavStyle}
                  aria-label="Show sidebar"
                  title="Show sidebar"
                  className={`hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors shrink-0 ${
                    isDark
                      ? "bg-white/5 border-white/10 text-slate-300 hover:text-white hover:border-[#FF6A00]/50"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:text-slate-900 hover:border-[#FF6A00]/50"
                  }`}
                >
                  <PanelLeft size={15} className="text-[#FF6A00]" />
                  <span>Sidebar</span>
                </button>
              )}
              <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
                {activeBreadcrumb.parent && (
                  <>
                    <span className={`truncate whitespace-nowrap ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                      {getNavLabel(activeBreadcrumb.parent)}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">/</span>
                  </>
                )}
                <h1 className="font-semibold truncate whitespace-nowrap">
                  {getNavLabel(activeBreadcrumb.title)}
                </h1>
              </nav>
            </div>

            <div className="flex items-center gap-2 lg:gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                className={`hidden md:flex items-center justify-between gap-3 px-3 py-2 rounded-xl border text-sm transition-colors w-56 lg:w-64 ${
                  isDark
                    ? "bg-white/5 border-white/10 text-slate-400 hover:bg-white/10 hover:text-slate-200"
                    : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-white hover:text-slate-800"
                }`}
                aria-label="Open command search"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search size={15} className="shrink-0" />
                  <span className="truncate">Search pages...</span>
                </span>
                <kbd className={`text-[11px] font-semibold px-1.5 py-0.5 rounded tabular-nums shrink-0 ${isDark ? "bg-white/10 text-slate-400" : "bg-slate-200/80 text-slate-500"}`}>
                  ⌘K
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                className={`md:hidden p-2.5 rounded-xl transition-colors border ${isDark ? "bg-white/5 border-white/5 hover:bg-white/10 text-slate-300" : "bg-white border-slate-200 hover:bg-slate-50 text-slate-600"}`}
                aria-label="Search pages"
              >
                <Search size={17} />
              </button>

              <div className="relative" ref={quickActionRef}>
                <button
                  type="button"
                  onClick={() => setQuickActionOpen(!quickActionOpen)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold text-white transition-colors bg-[#FF6A00] hover:bg-[#e55f00] whitespace-nowrap shrink-0"
                >
                  <Plus size={16} />
                  <span>Create</span>
                </button>
                {quickActionOpen && (
                  <div className={`absolute right-0 top-12 w-52 rounded-xl border p-1.5 z-50 shadow-2xl animate-in slide-in-from-top-2 ${isDark ? "bg-[#1f2937] border-white/10" : "bg-white border-slate-200"}`}>
                    <button onClick={() => { setQuickActionOpen(false); navigate("/app/telegram/form-bot?new=1"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-200" : "hover:bg-slate-50 text-slate-700"}`}>
                      <ClipboardList size={15} className="text-[#FF6A00]" /> New Telegram Form
                    </button>
                    <button onClick={() => { setQuickActionOpen(false); navigate("/app/broadcast"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-200" : "hover:bg-slate-50 text-slate-700"}`}>
                      <PlayCircle size={15} className="text-sky-500" /> New Broadcast
                    </button>
                    <button onClick={() => { setQuickActionOpen(false); navigate("/app/contacts"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-200" : "hover:bg-slate-50 text-slate-700"}`}>
                      <Users size={15} className="text-indigo-500" /> Add Customer
                    </button>
                    <button onClick={() => { setQuickActionOpen(false); navigate("/app/flow-builder"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-200" : "hover:bg-slate-50 text-slate-700"}`}>
                      <Workflow size={15} className="text-emerald-500" /> Create Flow
                    </button>
                  </div>
                )}
              </div>

              <div className="relative" ref={notifRef}>
                <button type="button" onClick={() => setNotifOpen((o) => !o)} className={`relative p-2.5 rounded-xl transition-colors border ${isDark ? "bg-white/5 border-white/5 hover:bg-white/10 text-slate-300" : "bg-white border-slate-200 hover:bg-slate-50 text-slate-600"}`} aria-label="Notifications" aria-expanded={notifOpen}>
                  <Bell size={18} className={unreadCount > 0 ? "text-[#FF6A00]" : ""} />
                  {unreadCount > 0 && (
                    <span className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[#FF6A00] text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums border-2 ${isDark ? "border-[#0b101e]" : "border-white"}`}>
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && renderNotificationDropdown(false)}
              </div>

              <div className="relative" ref={userMenuRef}>
                <button
                  onClick={() => setUserMenuOpen((o) => !o)}
                  className={`flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-xl transition-all border ${isDark ? "bg-white/5 border-white/5 hover:bg-white/10" : "bg-white border-slate-200 hover:bg-slate-50 shadow-sm"}`}
                >
                  {user?.avatar ? (
                    <img loading="lazy" decoding="async" src={user.avatar} alt={user.name} className="w-8 h-8 rounded-lg object-cover shadow-md" />
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#FF6A00] to-[#FF4500] text-white flex items-center justify-center text-sm font-bold shadow-md">
                      {user?.name?.[0]?.toUpperCase()}
                    </div>
                  )}
                  <div className="hidden sm:flex flex-col items-start min-w-[80px]">
                    <span className="text-[13px] font-semibold truncate w-full text-left leading-tight">{user?.name}</span>
                    <span className="text-[11px] text-slate-400 capitalize font-medium">{user?.role}</span>
                  </div>
                  <ChevronDown size={14} className="text-slate-400 hidden sm:block ml-1" />
                </button>
                {userMenuOpen && (
                  <div className={`absolute right-0 top-14 w-60 rounded-2xl border p-1 z-50 shadow-2xl animate-in slide-in-from-top-2 ${isDark ? "bg-[#1f2937] border-white/10 shadow-black/50" : "bg-white border-slate-200 shadow-slate-200/60"}`}>
                    <div className="px-3 py-3 mb-1 bg-black/5 dark:bg-white/5 rounded-xl mx-1 mt-1">
                      <p className="text-sm font-bold truncate">{user?.name}</p>
                      <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                    </div>
                    <div className="space-y-0.5 mt-1 px-1">
                      {(user?.role === 'sales_partner' || user?.role === 'admin' || user?.role === 'superadmin') && (
                        <button onClick={() => { setUserMenuOpen(false); navigate("/app/partner-dashboard"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-emerald-500 font-medium rounded-lg ${isDark ? "hover:bg-white/5" : "hover:bg-slate-50"}`}>
                          <DollarSign size={16} /> Partner Panel
                        </button>
                      )}
                      <button onClick={() => { setUserMenuOpen(false); navigate("/app/team"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-300" : "hover:bg-slate-50 text-slate-700"}`}>
                        <Users size={16} /> Team Access
                      </button>
                      <button onClick={() => { setUserMenuOpen(false); navigate("/app/settings"); }} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-medium rounded-lg ${isDark ? "hover:bg-white/5 text-slate-300" : "hover:bg-slate-50 text-slate-700"}`}>
                        <Settings size={16} /> Preferences
                      </button>
                    </div>
                    <div className={`mt-1 pt-1 border-t px-1 ${isDark ? "border-white/10" : "border-slate-100"}`}>
                      <button onClick={handleLogout} className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm font-semibold text-rose-500 rounded-lg ${isDark ? "hover:bg-rose-500/10" : "hover:bg-rose-50"}`}>
                        <LogOut size={16} /> Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className={`flex-1 ${location.pathname.startsWith('/app/conversations') || location.pathname.startsWith('/app/automation') ? 'overflow-hidden p-0' : 'overflow-y-auto px-3 sm:px-4 lg:px-6 py-4 sm:py-6 pb-6'} custom-scrollbar relative`}>
          <div className="h-full animate-fade-in max-w-[1600px] mx-auto w-full">
            {!currentOrganization ? (
              <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <div className={`p-8 rounded-3xl max-w-md w-full border text-center shadow-xl ${isDark ? 'bg-[#1f2937] border-white/10' : 'bg-white border-slate-200'}`}>
                  <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-6 ${isDark ? 'bg-white/5' : 'bg-slate-50'}`}>
                    {isAutoCreating ? <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#FF6A00]"></div> : <Building2 size={32} className="text-[#FF6A00]" />}
                  </div>
                  <h2 className="text-2xl font-bold mb-3">{isAutoCreating ? 'Setting up...' : 'Workspace Required'}</h2>
                  <p className={`mb-8 text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {isAutoCreating ? "Setting up your default workspace..." : "You need an active workspace to use the platform's features."}
                  </p>
                </div>
              </div>
            ) : (
              <div className={location.pathname.startsWith('/app/automation') ? 'h-full min-h-0' : 'space-y-6 min-h-full'}>
                <div
                  key={`${currentOrganization?._id || 'org'}-${recoveryKey}`}
                  className="w-full h-full"
                >
                  <Suspense
                    fallback={
                      <div className="flex items-center justify-center min-h-[45vh]">
                        <div className="animate-spin rounded-full h-8 w-8 border-2 border-slate-200 dark:border-white/10 border-t-[#FF6A00]" />
                      </div>
                    }
                  >
                    <Outlet context={{ onboardingStatus, isOnboardingLoading }} />
                  </Suspense>
                </div>
              </div>
            )}
          </div>
        </main>

        <CommandPalette
          open={commandOpen}
          onClose={handleCloseSearch}
          navItems={commandNavItems}
          onNavigate={handleNavigate}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
        />

        <RadialNavOrb
          currentPath={location.pathname}
          onNavigate={handleNavigate}
          onPrefetch={prefetchRoute}
          onOpenSearch={handleOpenSearch}
          unreadCount={unreadCount}
          canSeeCustomers={canSeeCustomers}
          canSeeFormBot={canSeeFormBot}
          canSeeSocialHub={canSeeSocialHub}
          navItems={commandNavItems}
          isDark={isDark}
          hidden={hideMobileNav || commandOpen || sidebarOpen}
          navStyle={navStyle}
          onToggleNavStyle={toggleNavStyle}
        />
      </div>
    </div>
  );
}
