import React, { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import {
  Bot,
  Zap,
  BarChart3,
  Workflow,
  Menu,
  X,
  ArrowRight,
  Globe,
  Sparkles,
  CheckCircle2,
  Star,
  MapPin,
  CalendarDays,
  BadgeCheck,
  Play,
  Layers,
  ChevronRight,
  ChevronDown,
  TrendingUp,
  ArrowUpRight,
  Sun,
  Moon,
  ShieldCheck,
  Inbox,
  Quote,
} from "lucide-react";
import { useAuthStore, useBrandingStore } from "../store";
import PWAInstallButton from "../components/common/PWAInstallButton";
import FooterSocialIcons from "../components/common/FooterSocialIcons";
import {
  WhatsAppLogo,
  InstagramLogo,
  FacebookLogo,
  TelegramLogo,
  YouTubeLogo,
  LinkedInLogo,
  MetaLogo,
  BrandLogo,
} from "../components/common/BrandLogos";

/* ─────────────────────────────────────────────────────────
   Premium Light Theme Tokens (Self-contained)
   Background:    #FFFFFF (White) & #F8FAFC (Slate 50)
   Surface:       #FFFFFF with subtle shadows
   Primary Text:  #0F172A (Slate 900)
   Muted Text:    #64748B (Slate 500)
   Accent Blue:   #2563EB (Blue 600)
   Accent Light:  #EFF6FF (Blue 50)
───────────────────────────────────────────────────────── */

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] },
  },
};

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.1 } },
};

/* ─── Global styles: Clean modern sans-serif ─── */
const GlobalStyles = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

    .gflow-sans {
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
    }

    @keyframes gflow-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
    .gflow-marquee { animation: gflow-marquee 35s linear infinite; }

    @keyframes gflow-float {
      0%, 100% { transform: translateY(0px) rotate(0deg); }
      50% { transform: translateY(-12px) rotate(2deg); }
    }
    .gflow-float { animation: gflow-float 6s ease-in-out infinite; }

    .gflow-gradient-text {
      background: linear-gradient(135deg, #0F172A 0%, #334155 40%, #1E40AF 70%, #2563EB 100%);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }

    .premium-glass-card {
      background: linear-gradient(145deg, rgba(255,255,255,0.97) 0%, rgba(248,250,252,0.92) 100%);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(226,232,240,0.95);
      box-shadow: 0 28px 60px -16px rgba(15,23,42,0.12), 0 0 0 1px rgba(255,255,255,0.75) inset;
    }

    .dark .premium-glass-card,
    [data-theme='dark'] .premium-glass-card {
      background: linear-gradient(145deg, rgba(15,23,42,0.94) 0%, rgba(8,13,26,0.96) 100%);
      border: 1px solid rgba(51,65,85,0.7);
      box-shadow: 0 30px 70px -15px rgba(0,0,0,0.65), 0 0 0 1px rgba(148,163,184,0.08) inset;
    }

    html { scroll-behavior: smooth; scroll-padding-top: 96px; }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
      .gflow-marquee, .gflow-float { animation: none !important; }
      * { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    }

    .gflow-sans a:focus-visible,
    .gflow-sans button:focus-visible {
      outline: 2px solid #2563EB;
      outline-offset: 2px;
    }
  `}</style>
);

/* ─── Interactive Product Tour Modal ─── */
const ProductTourModal = ({ open, onClose, onStart }) => {
  const [step, setStep] = useState(0);
  const steps = [
    {
      title: "Unified Omnichannel Inbox",
      badge: "Step 1 of 3",
      desc: "Respond to WhatsApp, Instagram, Facebook, and Telegram conversations from a single real-time inbox — with full support for images, voice notes, stickers, and AI drafts.",
      icon: Inbox,
      color: "bg-blue-50 text-blue-600",
      highlights: [
        "Real-time WebSocket message sync across all channels",
        "One-click handoff between AI Agent and human support",
        "Full WhatsApp media: images, audio, stickers, GIFs & PDFs",
      ],
    },
    {
      title: "Autonomous AI Agents",
      badge: "Step 2 of 3",
      desc: "Train your AI assistant on your catalog, FAQs, and brand voice so customers get instant, accurate answers 24/7 — even while your team sleeps.",
      icon: Bot,
      color: "bg-indigo-50 text-indigo-600",
      highlights: [
        "Under 2-second average response time",
        "Multilingual replies in English, Hindi & Hinglish",
        "Automatic lead qualification & CRM tagging",
      ],
    },
    {
      title: "Content Scheduler & Broadcasts",
      badge: "Step 3 of 3",
      desc: "Plan Reels, Shorts, LinkedIn posts, and official WhatsApp Meta template broadcasts from one calendar with live delivery analytics.",
      icon: CalendarDays,
      color: "bg-emerald-50 text-emerald-600",
      highlights: [
        "Multi-platform visual calendar for 6 channels",
        "Segmented WhatsApp broadcasts with real-time read rates",
        "Actionable campaign & conversion analytics",
      ],
    },
  ];

  const current = steps[step];
  const Icon = current.icon;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ duration: 0.25 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span className="text-sm font-bold text-slate-900">Graxion Flow Product Tour</span>
              </div>
              <button
                onClick={onClose}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-2 mb-6">
                {steps.map((s, idx) => (
                  <button
                    key={s.title}
                    onClick={() => setStep(idx)}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all ${
                      step === idx
                        ? "bg-blue-600 text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {idx + 1}. {s.title.split(" ")[0]}
                  </button>
                ))}
              </div>

              <div className="flex items-start gap-4 mb-6">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${current.color}`}>
                  <Icon className="w-6 h-6" />
                </div>
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
                    {current.badge}
                  </span>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
                    {current.title}
                  </h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{current.desc}</p>
                </div>
              </div>

              <div className="bg-slate-50 rounded-2xl p-4 sm:p-5 border border-slate-100 space-y-3">
                {current.highlights.map((h) => (
                  <div key={h} className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>{h}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {step < steps.length - 1 ? (
                  <button
                    onClick={() => setStep((s) => s + 1)}
                    className="text-sm font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                  >
                    Next feature <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-slate-500">Ready in under 10 minutes</span>
                )}
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={onClose}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-full text-sm font-bold text-slate-600 hover:text-slate-900 transition-colors"
                >
                  Maybe later
                </button>
                <button
                  onClick={onStart}
                  className="flex-1 sm:flex-none px-6 py-2.5 rounded-full text-sm font-bold text-white bg-slate-900 hover:bg-blue-600 transition-colors"
                >
                  Start free trial
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default function Home() {
  const navigate = useNavigate();
  const { branding, fetchBranding } = useBrandingStore();
  const { isAuthenticated } = useAuthStore();
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const [activeSection, setActiveSection] = useState("");
  const [activePreviewTab, setActivePreviewTab] = useState("whatsapp");
  const [activeInboxIdx, setActiveInboxIdx] = useState(0);
  const [activeWorkflowStep, setActiveWorkflowStep] = useState(0);

  const brandName = "Graxion Flow";
  const tagline = "AI-Powered Social Operations";
  const contactEmail = useMemo(
    () => branding?.branding_contact_email || "hello@graxion.in",
    [branding],
  );
  const contactPhone = useMemo(
    () => branding?.branding_contact_phone || "",
    [branding],
  );
  const footerText = useMemo(
    () =>
      branding?.branding_footer_text || "© 2026 Graxion. All rights reserved.",
    [branding],
  );
  const logoUrl =
    branding?.branding_logo_url ||
    "https://res.cloudinary.com/dh6uiegxw/image/upload/f_auto,q_auto,w_280/v1784957805/social_hub/qth6s6bzkoawy0q1qprl.png";

  const address = useMemo(() => branding?.branding_address || "", [branding]);

  const testimonials = [
    {
      quote:
        "Graxion Flow completely transformed our workflow. It feels like an Apple product—clean, incredibly fast, and it just works out of the box.",
      name: "Marketing Lead",
      role: "D2C brand",
      avatar: "bg-blue-100 text-blue-700",
      initials: "ML",
    },
    {
      quote:
        "The interface is gorgeous. We finally ditched our clunky legacy tools. Scheduling and AI replies in one clean dashboard saves us 15 hours a week.",
      name: "Founder",
      role: "E-commerce store",
      avatar: "bg-indigo-100 text-indigo-700",
      initials: "FD",
    },
    {
      quote:
        "It's rare to find B2B software that looks this good and performs even better. The WhatsApp automation alone paid for itself on day one.",
      name: "Head of Support",
      role: "SaaS company",
      avatar: "bg-emerald-100 text-emerald-700",
      initials: "HS",
    },
  ];

  const faqs = [
    {
      q: "Do I need a credit card to start?",
      a: "No. You can start on the free plan without any card details. Add billing only when you decide to upgrade to a paid plan.",
    },
    {
      q: "Which channels does Graxion Flow support?",
      a: "WhatsApp Business, Instagram, Facebook, YouTube, LinkedIn and Telegram — managed from one inbox, calendar and analytics workspace.",
    },
    {
      q: "How long does setup take?",
      a: "Most teams go live in under 10 minutes. Connect your accounts with secure OAuth, pick a template and start scheduling — no code or webhook setup required.",
    },
    {
      q: "How is my data protected?",
      a: "Access tokens are encrypted, every workspace uses role-based permissions, and sensitive actions are written to an audit trail. You can request account and data deletion at any time.",
    },
    {
      q: "Can I manage a team on one account?",
      a: "Yes. Organisations can invite team members with roles such as owner, admin, editor and viewer, so everyone sees only what they should.",
    },
    {
      q: "Can I cancel or change plans later?",
      a: "Absolutely. Upgrade, downgrade or cancel from Settings whenever you want. Your workspace data stays intact if you come back.",
    },
  ];

  const platforms = [
    {
      name: "WhatsApp Business",
      desc: "Official Cloud API inbox, AI auto-replies, stickers, voice notes & template broadcasts.",
      icon: WhatsAppLogo,
      badge: "Official Cloud API",
      metaPowered: true,
    },
    {
      name: "Instagram",
      desc: "Auto-DM from Reel comments, story replies, and visual post scheduling.",
      icon: InstagramLogo,
      badge: "Meta Graph API",
      metaPowered: true,
    },
    {
      name: "Facebook",
      desc: "Centralized Messenger conversations, page publishing & comment management.",
      icon: FacebookLogo,
      badge: "Pages & Messenger",
      metaPowered: true,
    },
    {
      name: "Telegram",
      desc: "Instant bot automation, customer support threads & channel broadcasts.",
      icon: TelegramLogo,
      badge: "Bot & Channel API",
      metaPowered: false,
    },
    {
      name: "YouTube",
      desc: "Schedule Shorts & video releases with unified engagement analytics.",
      icon: YouTubeLogo,
      badge: "YouTube Data API",
      metaPowered: false,
    },
    {
      name: "LinkedIn",
      desc: "Company page & executive content scheduling with team approval workflows.",
      icon: LinkedInLogo,
      badge: "Marketing API",
      metaPowered: false,
    },
  ];

  const workflowSteps = [
    {
      step: "01",
      title: "Connect your social accounts",
      desc: "Authorize WhatsApp Business, Instagram, Facebook, YouTube, LinkedIn, and Telegram in a few clicks with secure OAuth.",
      icon: Globe,
    },
    {
      step: "02",
      title: "Configure your AI assistant",
      desc: "Upload your business knowledge, pricing, and brand tone so Graxion Flow replies accurately and stays on-topic 24/7.",
      icon: Bot,
    },
    {
      step: "03",
      title: "Schedule, automate & grow",
      desc: "Launch multi-channel posts, send targeted WhatsApp broadcasts, and watch conversations convert in real time.",
      icon: TrendingUp,
    },
  ];

  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("app-theme") || "light";
  });

  useEffect(() => {
    const handleThemeChange = (e) => {
      if (e.detail?.theme) setTheme(e.detail.theme);
    };
    window.addEventListener("app-theme-change", handleThemeChange);
    return () => window.removeEventListener("app-theme-change", handleThemeChange);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    localStorage.setItem("app-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    window.dispatchEvent(new CustomEvent("app-theme-change", { detail: { theme: nextTheme } }));
  };

  useEffect(() => {
    fetchBranding().catch(() => {});
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, [fetchBranding]);

  useEffect(() => {
    document.title = `${brandName} — ${tagline}`;
  }, [brandName, tagline]);

  useEffect(() => {
    const isOverlayOpen = mobileMenuOpen || demoOpen;
    document.body.style.overflow = isOverlayOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileMenuOpen, demoOpen]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      setMobileMenuOpen(false);
      setDemoOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const sections = ["features", "workflow", "platforms", "faq"];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        });
      },
      { rootMargin: "-40% 0px -50% 0px", threshold: 0 },
    );
    sections.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  const goAuth = (path) => {
    if (isAuthenticated) {
      navigate("/app/dashboard");
    } else {
      navigate(path);
    }
  };

  return (
    <div className="gflow-sans min-h-screen bg-[#F8FAFC] dark:bg-[#080C15] text-slate-900 dark:text-slate-100 selection:bg-blue-100 selection:text-blue-900 overflow-x-clip">
      <GlobalStyles />

      {/* ─── HEADER / NAVBAR ─── */}
      <header
        className={`fixed top-0 left-0 right-0 z-50 bg-white/95 dark:bg-[#0B0F19]/95 backdrop-blur-xl border-b transition-all duration-200 ${
          isScrolled
            ? "border-slate-200/90 dark:border-slate-800 shadow-sm shadow-slate-900/5"
            : "border-slate-200/60 dark:border-slate-800/60"
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <Link to="/" className="flex items-center gap-2.5 group shrink-0">
            <img
              src={logoUrl}
              alt={brandName}
              className="h-8 w-auto max-w-[140px] object-contain shrink-0 group-hover:scale-105 transition-transform"
            />
            <span className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              {brandName}
            </span>
          </Link>

          {/* Desktop Center Nav */}
          <nav className="hidden md:flex items-center gap-1 bg-slate-100/80 dark:bg-slate-900/80 px-2 py-1.5 rounded-full border border-slate-200/70 dark:border-slate-800">
            {[
              { name: "Features", href: "#features", id: "features" },
              { name: "Workflow", href: "#workflow", id: "workflow" },
              { name: "Platforms", href: "#platforms", id: "platforms" },
              { name: "FAQ", href: "#faq", id: "faq" },
            ].map((item) => (
              <a
                key={item.id}
                href={item.href}
                className={`px-3.5 py-1 rounded-full text-[13px] font-semibold transition-colors ${
                  activeSection === item.id
                    ? "bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {item.name}
              </a>
            ))}
            <Link
              to="/pricing"
              className="px-3.5 py-1 rounded-full text-[13px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Pricing
            </Link>
          </nav>

          {/* Desktop Right Controls */}
          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            <PWAInstallButton variant="pill" />
            <button
              onClick={toggleTheme}
              type="button"
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-600" />
              )}
            </button>

            {!isAuthenticated && (
              <button
                onClick={() => goAuth("/login")}
                className="px-3.5 py-2 text-[14px] font-bold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                Log in
              </button>
            )}
            <button
              onClick={() => goAuth("/register")}
              className="px-5 py-2 text-[14px] font-bold rounded-full text-white bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 shadow-sm transition-all active:scale-95"
            >
              {isAuthenticated ? "Dashboard" : "Get Started"}
            </button>
          </div>

          {/* Mobile Controls */}
          <div className="flex md:hidden items-center gap-2 shrink-0">
            <PWAInstallButton variant="mobile-icon" isDark={theme === "dark"} />
            <button
              onClick={() => goAuth("/register")}
              className="px-3.5 h-9 text-xs font-bold rounded-full text-white bg-blue-600 hover:bg-blue-700 shadow-xs transition-colors active:scale-95"
            >
              {isAuthenticated ? "Dashboard" : "Start"}
            </button>
            <button
              onClick={toggleTheme}
              type="button"
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 flex items-center justify-center"
            >
              {theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
            </button>
            <button
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 flex items-center justify-center"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-white/98 dark:bg-[#080C15]/98 backdrop-blur-2xl flex flex-col md:hidden"
          >
            <div className="flex justify-between items-center p-5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <img src={logoUrl} alt={brandName} className="h-8 w-auto max-w-[140px] object-contain shrink-0" />
                <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">{brandName}</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-full bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
              {[
                { label: "Features", href: "#features" },
                { label: "Workflow", href: "#workflow" },
                { label: "Platforms", href: "#platforms" },
                { label: "FAQ", href: "#faq" },
              ].map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-xl font-bold text-slate-800 dark:text-slate-100 hover:text-blue-600"
                >
                  {link.label}
                </a>
              ))}
              <Link
                to="/pricing"
                onClick={() => setMobileMenuOpen(false)}
                className="block text-xl font-bold text-slate-800 dark:text-slate-100 hover:text-blue-600"
              >
                Pricing
              </Link>
              <Link
                to="/integrations"
                onClick={() => setMobileMenuOpen(false)}
                className="block text-xl font-bold text-slate-800 dark:text-slate-100 hover:text-blue-600"
              >
                Integrations
              </Link>
            </div>

            <div className="p-5 space-y-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  goAuth("/register");
                }}
                className="w-full py-3.5 rounded-xl font-bold text-base text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25"
              >
                {isAuthenticated ? "Open Dashboard" : "Start for free"}
              </button>
              {!isAuthenticated && (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    goAuth("/login");
                  }}
                  className="w-full py-3.5 rounded-xl font-bold text-base bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                >
                  Sign in
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── HERO SECTION ─── */}
      <section className="relative pt-32 sm:pt-40 pb-20 sm:pb-28 overflow-hidden bg-gradient-to-b from-blue-50/70 via-[#F8FAFC] to-white dark:from-blue-950/20 dark:via-[#080C15] dark:to-[#080C15]">
        {/* Soft Ambient Gradient Orbs */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-24 right-1/4 w-[480px] h-[480px] bg-gradient-to-br from-blue-200/45 via-indigo-200/30 to-purple-200/20 dark:from-blue-600/15 dark:via-indigo-600/10 dark:to-transparent rounded-full blur-[90px]" />
          <div className="absolute top-32 -left-24 w-[420px] h-[420px] bg-gradient-to-tr from-emerald-100/50 via-blue-100/40 to-transparent dark:from-emerald-500/10 dark:to-transparent rounded-full blur-[80px]" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <motion.div
            variants={stagger}
            initial="hidden"
            animate="show"
            className="text-center max-w-4xl mx-auto"
          >
            {/* Pill Badge */}
            <motion.div variants={fadeUp} className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-blue-100 dark:border-slate-800 shadow-sm mb-6">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span className="text-xs sm:text-sm font-bold text-blue-700 dark:text-blue-400">
                AI-Powered Social Operations Workspace
              </span>
            </motion.div>

            {/* Headline */}
            <motion.h1
              variants={fadeUp}
              className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight leading-[1.06] text-slate-900 dark:text-white"
            >
              Automate every social channel in{" "}
              <span className="gflow-gradient-text dark:text-blue-400">one smart workspace.</span>
            </motion.h1>

            {/* Subtitle */}
            <motion.p
              variants={fadeUp}
              className="mt-6 text-base sm:text-xl text-slate-600 dark:text-slate-400 max-w-2xl mx-auto leading-relaxed font-medium"
            >
              Unify WhatsApp Business, Instagram, Facebook, YouTube, LinkedIn, and Telegram. Schedule content, deploy 24/7 AI replies, and track revenue — without switching tabs.
            </motion.p>

            {/* Hero CTA Row */}
            <motion.div
              variants={fadeUp}
              className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4"
            >
              <button
                onClick={() => goAuth("/register")}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-full text-base font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-600/25 transition-all active:scale-95"
              >
                {isAuthenticated ? "Open Dashboard" : "Start for free"}
                <ArrowRight className="w-5 h-5" />
              </button>

              <button
                onClick={() => setDemoOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-4 rounded-full text-base font-bold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-300 hover:text-blue-600 shadow-sm transition-all"
              >
                <Play className="w-4 h-4 fill-blue-600 text-blue-600" />
                Watch product tour
              </button>
            </motion.div>

            {/* Trust Micro-Badges */}
            <motion.div
              variants={fadeUp}
              className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400"
            >
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" /> No credit card required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MetaLogo className="w-5 h-3.5" /> Official Meta Cloud API
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Go live in 10 minutes
              </span>
            </motion.div>
          </motion.div>

          {/* Interactive Glass Dashboard Showcase */}
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
            className="mt-14 sm:mt-16 max-w-5xl mx-auto"
          >
            <div className="premium-glass-card rounded-3xl p-4 sm:p-6">
              {/* Top Browser / App Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-200/80 dark:border-slate-800/90">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-rose-400" />
                  <span className="w-3 h-3 rounded-full bg-amber-400" />
                  <span className="w-3 h-3 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100/90 dark:bg-slate-800/80 px-2.5 py-1 rounded-md border border-slate-200/70 dark:border-slate-700/70">
                    flow.graxion.in / workspace
                  </span>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/90 p-1 rounded-full border border-slate-200/70 dark:border-slate-700/70">
                  {[
                    { id: "whatsapp", label: "WhatsApp AI", showLogo: true },
                    { id: "scheduler", label: "Scheduler" },
                    { id: "analytics", label: "Analytics" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActivePreviewTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                        activePreviewTab === tab.id
                          ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {tab.showLogo && <WhatsAppLogo className="w-3.5 h-3.5 rounded-[4px]" />}
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preview Body */}
              {activePreviewTab === "whatsapp" && (() => {
                const inboxThreads = [
                  {
                    name: "Priya Sharma",
                    initials: "PS",
                    ch: "WhatsApp",
                    chLabel: "WhatsApp Business · AI Active",
                    msg: "Sent a voice note + product photo",
                    time: "Just now",
                    replySpeed: "Reply in 1.2s",
                    avatarBg: "bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/25",
                    badgeCls: "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200/80 dark:border-emerald-500/30",
                    dotCls: "bg-emerald-500",
                    customerMsg: "Hi! Do you have this ceramic set in stock for Pune delivery before Friday?",
                    aiMsg: "Hi Priya! Yes, it's in stock and delivers to Pune within 48 hours with free shipping. Shall I send your checkout link?",
                    aiTag: "Stock Verified · Checkout Ready",
                  },
                  {
                    name: "Rohan Verma",
                    initials: "RV",
                    ch: "Instagram",
                    chLabel: "Instagram DM · Comment-to-DM",
                    msg: "Commented 'PRICE' on Reel",
                    time: "2m ago",
                    replySpeed: "Auto-DM in 0.9s",
                    avatarBg: "bg-gradient-to-br from-pink-500 via-rose-500 to-amber-500 text-white shadow-pink-500/25",
                    badgeCls: "text-pink-700 dark:text-pink-300 bg-pink-50 dark:bg-pink-500/15 border-pink-200/80 dark:border-pink-500/30",
                    dotCls: "bg-pink-500",
                    customerMsg: "Commented 'PRICE' on your Ceramic Dinnerware Reel",
                    aiMsg: "Hey Rohan! Thanks for commenting. The 12-piece ceramic set is ₹2,499 (15% off today). Tap below to view photos & order!",
                    aiTag: "Reel Trigger Matched · Link Sent",
                  },
                  {
                    name: "Kiran Traders",
                    initials: "KT",
                    ch: "Telegram",
                    chLabel: "Telegram Bot · Wholesale AI",
                    msg: "Shared wholesale order sheet",
                    time: "8m ago",
                    replySpeed: "Reply in 1.4s",
                    avatarBg: "bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sky-500/25",
                    badgeCls: "text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-500/15 border-sky-200/80 dark:border-sky-500/30",
                    dotCls: "bg-sky-500",
                    customerMsg: "Uploaded bulk_order_oct.xlsx — Need GST invoice for 120 units to Surat.",
                    aiMsg: "Received your 120-unit sheet! Total with 18% GST & bulk tier discount is ₹1,84,200. Proforma invoice is attached & ready.",
                    aiTag: "Sheet Parsed · GST Quote Sent",
                  },
                ];
                const current = inboxThreads[activeInboxIdx] || inboxThreads[0];

                return (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
                    {/* Left Column: Active Inbox List */}
                    <div className="md:col-span-5 bg-slate-100/80 dark:bg-slate-900/70 rounded-2xl p-3.5 sm:p-4 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between px-1 pb-1">
                        <span className="text-[11px] font-extrabold tracking-wider uppercase text-slate-500 dark:text-slate-400">
                          ACTIVE INBOX
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/70 dark:border-emerald-500/25 px-2.5 py-0.5 rounded-full">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Live Sync
                        </span>
                      </div>

                      {inboxThreads.map((row, idx) => {
                        const isSelected = idx === activeInboxIdx;
                        return (
                          <button
                            key={row.name}
                            type="button"
                            onClick={() => setActiveInboxIdx(idx)}
                            className={`w-full p-3 rounded-xl border text-left transition-all duration-200 ${
                              isSelected
                                ? "bg-white dark:bg-slate-800/95 border-blue-300 dark:border-blue-500/50 shadow-sm ring-1 ring-blue-500/15 dark:ring-blue-400/20"
                                : "bg-white/75 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800/90 hover:bg-white dark:hover:bg-slate-800/60 hover:border-slate-300 dark:hover:border-slate-700"
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0 shadow-sm ${row.avatarBg}`}>
                                {row.initials}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {row.name}
                                  </span>
                                  <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">
                                    {row.time}
                                  </span>
                                </div>
                                <p className="text-[11.5px] text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                                  {row.msg}
                                </p>
                                <div className="mt-2 flex items-center justify-between">
                                  <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold pl-1.5 pr-2 py-0.5 rounded-full border ${row.badgeCls}`}>
                                    <BrandLogo name={row.ch} className="w-3.5 h-3.5 rounded-[4px]" />
                                    {row.ch}
                                  </span>
                                  {isSelected && (
                                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                                      Viewing →
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Right Column: Live Conversation + KPI Strip */}
                    <div className="md:col-span-7 bg-white dark:bg-slate-900/90 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between space-y-4">
                      {/* Thread Header */}
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <div className={`w-9 h-9 rounded-full font-extrabold text-xs flex items-center justify-center shadow-sm ${current.avatarBg}`}>
                              {current.initials}
                            </div>
                            <span className="absolute -bottom-1 -right-1 rounded-[5px] ring-2 ring-white dark:ring-slate-900 overflow-hidden shadow-xs">
                              <BrandLogo name={current.ch} className="w-4 h-4" />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {current.name}
                            </p>
                            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold truncate">
                              {current.chLabel}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-500/30 shrink-0">
                          <Zap className="w-3 h-3" />
                          {current.replySpeed}
                        </span>
                      </div>

                      {/* Chat Messages */}
                      <div className="space-y-3 text-xs sm:text-[13px] leading-relaxed">
                        <div className="max-w-[88%] bg-slate-100 dark:bg-slate-800/90 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/70 rounded-2xl rounded-tl-sm px-4 py-3 text-left">
                          <p>{current.customerMsg}</p>
                          <span className="block mt-1.5 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                            Customer · {current.time}
                          </span>
                        </div>

                        <div className="max-w-[88%] ml-auto bg-gradient-to-br from-blue-600 to-indigo-600 dark:from-blue-600 dark:to-indigo-500 text-white rounded-2xl rounded-tr-sm px-4 py-3 shadow-md shadow-blue-600/20 text-left">
                          <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-blue-100 mb-1">
                            <Sparkles className="w-3 h-3" /> Graxion AI
                          </div>
                          <p className="text-white/95">{current.aiMsg}</p>
                          <div className="mt-2 pt-2 border-t border-white/15 flex items-center justify-between gap-2 text-[10px] font-semibold text-blue-100">
                            <span>{current.aiTag}</span>
                            <span>Delivered ✓✓</span>
                          </div>
                        </div>
                      </div>

                      {/* KPI Metrics Footer */}
                      <div className="grid grid-cols-3 gap-2.5 sm:gap-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
                        <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 rounded-xl p-2.5 sm:p-3">
                          <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">98.4%</p>
                          <p className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                            AI Resolution
                          </p>
                        </div>
                        <div className="bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-500/25 rounded-xl p-2.5 sm:p-3">
                          <p className="text-sm sm:text-base font-extrabold text-blue-600 dark:text-blue-400">1.2s</p>
                          <p className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                            Avg. Reply
                          </p>
                        </div>
                        <div className="bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/25 rounded-xl p-2.5 sm:p-3">
                          <p className="text-sm sm:text-base font-extrabold text-emerald-600 dark:text-emerald-400">24/7</p>
                          <p className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                            Coverage
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {activePreviewTab === "scheduler" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
                  {[
                    {
                      day: "Monday · 10:00 AM",
                      channel: "Instagram Reel",
                      logos: ["instagram"],
                      title: "Summer Collection Launch",
                      stat: "Auto-DM Enabled",
                    },
                    {
                      day: "Wednesday · 2:30 PM",
                      channel: "WhatsApp Broadcast",
                      logos: ["whatsapp"],
                      title: "VIP Restock Alert (4,200 contacts)",
                      stat: "Meta Approved",
                      showMeta: true,
                    },
                    {
                      day: "Friday · 6:00 PM",
                      channel: "YouTube + LinkedIn",
                      logos: ["youtube", "linkedin"],
                      title: "Behind the Scenes Founder Story",
                      stat: "Cross-Post Ready",
                    },
                  ].map((item) => (
                    <div key={item.title} className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">{item.day}</span>
                        <div className="flex items-center gap-1">
                          {item.logos.map((logoKey) => (
                            <BrandLogo key={logoKey} name={logoKey} className="w-5 h-5 rounded-[6px] shadow-xs" />
                          ))}
                        </div>
                      </div>
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">{item.title}</h4>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{item.channel}</p>
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-500/25">
                        {item.showMeta && <MetaLogo className="w-3.5 h-2.5" />}
                        {item.stat}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {activePreviewTab === "analytics" && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-left">
                  {[
                    { label: "Messages Handled", value: "28,490", delta: "+34%" },
                    { label: "Broadcast Open Rate", value: "91.8%", delta: "+12%" },
                    { label: "Qualified Leads", value: "1,842", delta: "+48%" },
                    { label: "Hours Saved / Mo", value: "160 hrs", delta: "AI Powered" },
                  ].map((stat) => (
                    <div key={stat.label} className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{stat.label}</p>
                      <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{stat.value}</p>
                      <span className="inline-block mt-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">{stat.delta}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ─── CHANNEL MARQUEE STRIP ─── */}
      <section className="py-8 bg-white dark:bg-[#0A0F1C] border-y border-slate-100 dark:border-slate-800/80 overflow-hidden">
        <div className="flex w-max gflow-marquee items-center gap-12 px-6">
          {[
            ...platforms,
            { name: "Meta Cloud API", icon: MetaLogo, isMeta: true },
            ...platforms,
            { name: "Meta Cloud API", icon: MetaLogo, isMeta: true },
          ].map((p, idx) => {
            const Icon = p.icon;
            return (
              <div key={`${p.name}-${idx}`} className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300 font-bold text-sm">
                <Icon className={p.isMeta ? "w-7 h-5" : "w-6 h-6 rounded-[7px] shadow-xs"} />
                <span>{p.name}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* ─── FEATURES BENTO SECTION ─── */}
      <section id="features" className="py-20 sm:py-28 bg-white dark:bg-[#080C15]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 text-xs font-bold mb-4">
              <Zap className="w-3.5 h-3.5" /> Everything You Need
            </span>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Built for speed, clarity, and scale.
            </h2>
            <p className="mt-4 text-base sm:text-lg text-slate-600 dark:text-slate-400 font-medium">
              Replace scattered inbox tools, spreadsheets, and manual posting with one clean automation platform.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: Inbox,
                color: "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400",
                miniLogos: ["whatsapp", "instagram", "facebook", "telegram"],
                title: "Unified Rich-Media Inbox",
                desc: "Manage WhatsApp, Instagram, Facebook, and Telegram threads in real time — including images, stickers, voice notes, GIFs, and documents.",
              },
              {
                icon: Bot,
                color: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400",
                title: "24/7 Business AI Agents",
                desc: "Ground your AI assistant on your catalog and policies. Instant answers in under 2 seconds with seamless human takeover.",
              },
              {
                icon: CalendarDays,
                color: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400",
                miniLogos: ["instagram", "youtube", "linkedin", "facebook"],
                title: "Visual Content Scheduler",
                desc: "Plan, preview, and publish Reels, Shorts, carousels, and updates across every connected social profile from one calendar.",
              },
              {
                icon: WhatsAppLogo,
                isBrandLogo: true,
                showMetaBadge: true,
                title: "Official WhatsApp Broadcasts",
                desc: "Segment your real contacts, select custom lists or manual numbers, and dispatch Meta-approved templates with delivery tracking.",
              },
              {
                icon: BarChart3,
                color: "bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400",
                title: "Live Conversion Analytics",
                desc: "Track open rates, response times, AI token efficiency, and campaign performance in a clean visual dashboard.",
              },
              {
                icon: ShieldCheck,
                color: "bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400",
                title: "Team Roles & Security",
                desc: "Encrypted OAuth tokens, role-based permissions, and audit trails built for growing agencies and commerce teams.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="p-7 rounded-3xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-500/40 hover:shadow-lg hover:shadow-blue-500/5 transition-all"
                >
                  <div className="flex items-center justify-between gap-3 mb-5">
                    {feat.isBrandLogo ? (
                      <Icon className="w-12 h-12 rounded-[13px] shadow-sm" />
                    ) : (
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${feat.color}`}>
                        <Icon className="w-6 h-6" />
                      </div>
                    )}

                    {feat.miniLogos && (
                      <div className="flex items-center -space-x-1.5">
                        {feat.miniLogos.map((logoKey) => (
                          <span
                            key={logoKey}
                            className="rounded-[7px] ring-2 ring-[#F8FAFC] dark:ring-slate-900 overflow-hidden shadow-xs"
                          >
                            <BrandLogo name={logoKey} className="w-6 h-6" />
                          </span>
                        ))}
                      </div>
                    )}

                    {feat.showMetaBadge && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-full border border-slate-200/80 dark:border-slate-700">
                        <MetaLogo className="w-4 h-2.5" /> Meta API
                      </span>
                    )}
                  </div>
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white mb-2.5">
                    {feat.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                    {feat.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── WORKFLOW SECTION ─── */}
      <section id="workflow" className="py-20 sm:py-28 bg-[#F8FAFC] dark:bg-[#0B101D] border-y border-slate-200/70 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 text-xs font-bold mb-4 shadow-xs">
              <Workflow className="w-3.5 h-3.5" /> Simple 3-Step Setup
            </span>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Go live in under 10 minutes.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              {workflowSteps.map((w, idx) => {
                const Icon = w.icon;
                const active = activeWorkflowStep === idx;
                return (
                  <button
                    key={w.step}
                    onClick={() => setActiveWorkflowStep(idx)}
                    className={`w-full text-left p-6 rounded-3xl border transition-all flex items-start gap-4 ${
                      active
                        ? "bg-white dark:bg-slate-900 border-blue-500 shadow-lg shadow-blue-500/10"
                        : "bg-white/60 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800 hover:bg-white dark:hover:bg-slate-900"
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 font-extrabold text-sm ${
                        active ? "bg-blue-600 text-white" : "bg-blue-50 dark:bg-slate-800 text-blue-600"
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-blue-600 uppercase tracking-wider">
                        Step {w.step}
                      </span>
                      <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {w.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                        {w.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-6">
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-8 sm:p-10 shadow-xl shadow-slate-200/40 dark:shadow-none text-center space-y-5">
                {activeWorkflowStep === 0 ? (
                  <div className="flex flex-wrap items-center justify-center gap-2.5 mx-auto">
                    <WhatsAppLogo className="w-10 h-10 rounded-[11px] shadow-sm" />
                    <InstagramLogo className="w-10 h-10 rounded-[11px] shadow-sm" />
                    <FacebookLogo className="w-10 h-10 rounded-[11px] shadow-sm" />
                    <TelegramLogo className="w-10 h-10 rounded-[11px] shadow-sm" />
                    <YouTubeLogo className="w-10 h-10 rounded-[11px] shadow-sm" />
                    <LinkedInLogo className="w-10 h-10 rounded-[11px] shadow-sm" />
                  </div>
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center mx-auto">
                    <BadgeCheck className="w-9 h-9" />
                  </div>
                )}
                <span className="inline-block text-xs font-bold uppercase tracking-wider text-blue-600 bg-blue-50 dark:bg-blue-950/50 px-3 py-1 rounded-full">
                  Step {workflowSteps[activeWorkflowStep].step} Active
                </span>
                <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                  {workflowSteps[activeWorkflowStep].title}
                </h3>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                  {workflowSteps[activeWorkflowStep].desc}
                </p>
                <div className="pt-2">
                  <button
                    onClick={() => goAuth("/register")}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full text-sm font-bold text-white bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 transition-colors"
                  >
                    Try it free now <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── PLATFORMS / INTEGRATIONS SECTION ─── */}
      <section id="platforms" className="py-20 sm:py-28 bg-white dark:bg-[#080C15]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 text-xs font-bold mb-4">
                <Layers className="w-3.5 h-3.5" /> Native Integrations
              </span>
              <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                All 6 channels, officially connected.
              </h2>
            </div>
            <Link
              to="/integrations"
              className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-600 hover:text-blue-700"
            >
              View all integrations <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {platforms.map((p) => {
              const Icon = p.icon;
              return (
                <div
                  key={p.name}
                  className="p-6 rounded-3xl bg-[#F8FAFC] dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-blue-300 transition-all"
                >
                  <div className="flex items-center justify-between mb-4">
                    <Icon className="w-12 h-12 rounded-[13px] shadow-sm" />
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-full border border-slate-200/80 dark:border-slate-700">
                      {p.metaPowered && <MetaLogo className="w-4 h-2.5" />}
                      {p.badge}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mb-2">
                    {p.name}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {p.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── TESTIMONIALS SECTION ─── */}
      <section className="py-20 sm:py-28 bg-[#F8FAFC] dark:bg-[#0B101D] border-t border-slate-200/70 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 text-xs font-bold mb-4">
              <Star className="w-3.5 h-3.5 fill-current" /> Loved by Growing Teams
            </span>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Trusted by modern brands.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {testimonials.map((t) => (
              <div
                key={t.name}
                className="p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-6"
              >
                <div>
                  <Quote className="w-7 h-7 text-blue-200 dark:text-blue-900 mb-3" />
                  <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                    &ldquo;{t.quote}&rdquo;
                  </p>
                </div>
                <div className="flex items-center gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className={`w-10 h-10 rounded-full font-bold text-xs flex items-center justify-center ${t.avatar}`}>
                    {t.initials}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{t.name}</p>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t.role}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── FAQ SECTION ─── */}
      <section id="faq" className="py-20 sm:py-28 bg-white dark:bg-[#080C15]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Frequently asked questions
            </h2>
            <p className="mt-3 text-slate-600 dark:text-slate-400 font-medium">
              Everything you need to know about getting started with Graxion Flow.
            </p>
          </div>

          <div className="space-y-3">
            {faqs.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/60 overflow-hidden"
                >
                  <button
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="w-full px-6 py-4 text-left flex items-center justify-between gap-4"
                  >
                    <span className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${
                        isOpen ? "rotate-180 text-blue-600" : ""
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <p className="px-6 pb-5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─── FINAL CTA SECTION ─── */}
      <section className="py-16 sm:py-24 px-4 sm:px-6 lg:px-8 bg-[#F8FAFC] dark:bg-[#080C15]">
        <div className="max-w-5xl mx-auto rounded-[2rem] bg-gradient-to-br from-slate-900 via-blue-950 to-blue-900 p-8 sm:p-14 text-center text-white shadow-2xl shadow-blue-950/20">
          <div className="inline-flex items-center justify-center gap-2.5 mb-6 px-4 py-2 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md">
            <WhatsAppLogo className="w-7 h-7 rounded-[8px] shadow-sm" />
            <InstagramLogo className="w-7 h-7 rounded-[8px] shadow-sm" />
            <FacebookLogo className="w-7 h-7 rounded-[8px] shadow-sm" />
            <TelegramLogo className="w-7 h-7 rounded-[8px] shadow-sm" />
            <YouTubeLogo className="w-7 h-7 rounded-[8px] shadow-sm" />
            <LinkedInLogo className="w-7 h-7 rounded-[8px] shadow-sm" />
          </div>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Ready to put your social channels on autopilot?
          </h2>
          <p className="mt-4 text-blue-100 text-base sm:text-lg max-w-2xl mx-auto">
            Connect WhatsApp, Instagram, Facebook, Telegram, YouTube, and LinkedIn in minutes. Start free — no credit card required.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={() => goAuth("/register")}
              className="w-full sm:w-auto px-8 py-4 rounded-full font-bold text-slate-900 bg-white hover:bg-blue-50 shadow-lg transition-all"
            >
              {isAuthenticated ? "Open Dashboard" : "Get Started Free"}
            </button>
            <Link
              to="/pricing"
              className="w-full sm:w-auto px-8 py-4 rounded-full font-bold text-white border border-white/25 hover:bg-white/10 transition-all"
            >
              View Pricing
            </Link>
          </div>
        </div>
      </section>

      {/* ─── FOOTER ─── */}
      <footer className="pt-10 sm:pt-14 pb-10 border-t border-slate-200 dark:border-slate-800 bg-gradient-to-b from-slate-100 to-slate-200/60 dark:from-[#04070E] dark:to-[#020409]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 mb-7 sm:mb-10">
            {/* Brand */}
            <div className="lg:col-span-4">
              <Link to="/" className="inline-flex items-center gap-2.5 mb-3">
                <img src={logoUrl} alt={brandName} className="h-8 w-auto max-w-[140px] object-contain shrink-0" />
                <span className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                  {brandName}
                </span>
              </Link>
              <p className="text-slate-600 dark:text-slate-400 text-[13px] sm:text-sm max-w-sm leading-relaxed mb-4">
                One AI-powered workspace for WhatsApp, Instagram, Facebook, YouTube, LinkedIn and Telegram.
              </p>
              <FooterSocialIcons contactEmail={contactEmail} contactPhone={contactPhone} />
            </div>

            {/* Footer Page Columns — Balanced Side by Side */}
            <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 p-4 sm:p-6 shadow-xs lg:p-0 lg:bg-transparent lg:dark:bg-transparent lg:border-0 lg:rounded-none lg:shadow-none">
              <div className="grid grid-cols-3 gap-3 sm:gap-8">
                {/* Product */}
                <div className="min-w-0">
                  <h4 className="text-slate-900 dark:text-white font-extrabold text-[11px] sm:text-xs uppercase tracking-wider mb-3 sm:mb-4">
                    Product
                  </h4>
                  <ul className="space-y-2 sm:space-y-2.5 text-[12.5px] sm:text-sm leading-snug">
                    <li>
                      <a href="#features" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Features
                      </a>
                    </li>
                    <li>
                      <Link to="/pricing" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Pricing
                      </Link>
                    </li>
                    <li>
                      <Link to="/integrations" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Integrations
                      </Link>
                    </li>
                    <li>
                      <Link to="/roadmap" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Roadmap
                      </Link>
                    </li>
                    <li>
                      <Link to="/changelog" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Changelog
                      </Link>
                    </li>
                  </ul>
                </div>

                {/* Company */}
                <div className="min-w-0">
                  <h4 className="text-slate-900 dark:text-white font-extrabold text-[11px] sm:text-xs uppercase tracking-wider mb-3 sm:mb-4">
                    Company
                  </h4>
                  <ul className="space-y-2 sm:space-y-2.5 text-[12.5px] sm:text-sm leading-snug">
                    <li>
                      <Link to="/about-us" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        About Us
                      </Link>
                    </li>
                    <li>
                      <Link to="/blog" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Blog
                      </Link>
                    </li>
                    <li>
                      <Link to="/careers" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Careers
                      </Link>
                    </li>
                    <li>
                      <Link to="/contact" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Contact
                      </Link>
                    </li>
                    <li>
                      <Link to="/security" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Security
                      </Link>
                    </li>
                  </ul>
                </div>

                {/* Legal */}
                <div className="min-w-0">
                  <h4 className="text-slate-900 dark:text-white font-extrabold text-[11px] sm:text-xs uppercase tracking-wider mb-3 sm:mb-4">
                    Legal
                  </h4>
                  <ul className="space-y-2 sm:space-y-2.5 text-[12.5px] sm:text-sm leading-snug">
                    <li>
                      <Link to="/privacy-policy" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Privacy Policy
                      </Link>
                    </li>
                    <li>
                      <Link to="/terms-of-service" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Terms of Service
                      </Link>
                    </li>
                    <li>
                      <Link to="/cookie-policy" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Cookie Policy
                      </Link>
                    </li>
                    <li>
                      <Link to="/data-deletion-policy" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Data Deletion
                      </Link>
                    </li>
                    <li>
                      <Link to="/ai-policy" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        AI Ethics Policy
                      </Link>
                    </li>
                    <li>
                      <Link to="/acceptable-use" className="text-slate-600 dark:text-slate-400 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        Acceptable Use
                      </Link>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-col md:flex-row justify-between items-center gap-2.5 text-center md:text-left">
            <p className="text-slate-500 dark:text-slate-400 font-medium text-xs sm:text-sm">{footerText}</p>
            <div className="hidden md:flex flex-wrap items-center gap-3.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
              <Link to="/privacy-policy" className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors">Privacy</Link>
              <span>·</span>
              <Link to="/terms-of-service" className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors">Terms</Link>
              <span>·</span>
              <Link to="/security" className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors">Security</Link>
              <span>·</span>
              <Link to="/cookie-policy" className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors">Cookies</Link>
              {address && (
                <>
                  <span>·</span>
                  <span className="flex items-center gap-1 text-slate-400 dark:text-slate-500 font-normal">
                    <MapPin className="w-3.5 h-3.5" /> {address}
                  </span>
                </>
              )}
            </div>
            {address && (
              <span className="flex md:hidden items-center gap-1 text-xs text-slate-400 dark:text-slate-500">
                <MapPin className="w-3.5 h-3.5" /> {address}
              </span>
            )}
          </div>
        </div>
      </footer>

      {/* ─── PRODUCT TOUR MODAL ─── */}
      <ProductTourModal
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        onStart={() => {
          setDemoOpen(false);
          goAuth("/register");
        }}
      />
    </div>
  );
}
