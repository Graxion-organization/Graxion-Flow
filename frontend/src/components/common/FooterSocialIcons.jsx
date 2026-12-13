import React from "react";
import { Mail, Phone } from "lucide-react";

const HANDLE = "Graxionindia";

const SOCIAL_LINKS = [
  {
    name: "Instagram",
    href: `https://instagram.com/${HANDLE}`,
    ring: "hover:ring-pink-400/50",
    icon: (
      <svg viewBox="0 0 40 40" className="w-9 h-9 block" aria-hidden="true">
        <defs>
          <radialGradient id="ig-grad-footer" cx="30%" cy="107%" r="150%">
            <stop offset="0%" stopColor="#FDF497" />
            <stop offset="5%" stopColor="#FDF497" />
            <stop offset="45%" stopColor="#FD5949" />
            <stop offset="60%" stopColor="#D6249F" />
            <stop offset="90%" stopColor="#285AEB" />
          </radialGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="url(#ig-grad-footer)" />
        <rect
          x="10.5"
          y="10.5"
          width="19"
          height="19"
          rx="5.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.3"
        />
        <circle
          cx="20"
          cy="20"
          r="4.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.3"
        />
        <circle cx="25.4" cy="14.6" r="1.35" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    name: "YouTube",
    href: `https://youtube.com/@${HANDLE}`,
    ring: "hover:ring-red-400/50",
    icon: (
      <svg viewBox="0 0 40 40" className="w-9 h-9 block" aria-hidden="true">
        <defs>
          <linearGradient id="yt-grad-footer" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF1A1A" />
            <stop offset="100%" stopColor="#CC0000" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="url(#yt-grad-footer)" />
        <path
          d="M30.4 15.1a2.7 2.7 0 0 0-1.9-1.9C26.8 12.7 20 12.7 20 12.7s-6.8 0-8.5.5a2.7 2.7 0 0 0-1.9 1.9C9.1 16.8 9.1 20 9.1 20s0 3.2.5 4.9a2.7 2.7 0 0 0 1.9 1.9c1.7.5 8.5.5 8.5.5s6.8 0 8.5-.5a2.7 2.7 0 0 0 1.9-1.9c.5-1.7.5-4.9.5-4.9s0-3.2-.5-4.9Z"
          fill="#FFFFFF"
        />
        <polygon points="17.8,16.8 23.6,20 17.8,23.2" fill="#FF0000" />
      </svg>
    ),
  },
  {
    name: "Facebook",
    href: `https://facebook.com/${HANDLE}`,
    ring: "hover:ring-blue-400/50",
    icon: (
      <svg viewBox="0 0 40 40" className="w-9 h-9 block" aria-hidden="true">
        <defs>
          <linearGradient id="fb-grad-footer" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#18ACFE" />
            <stop offset="100%" stopColor="#0163E0" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="url(#fb-grad-footer)" />
        <path
          d="M25.2 21.5l.65-4.2h-4.05v-2.72c0-1.15.56-2.27 2.37-2.27H26V8.73s-1.66-.28-3.25-.28c-3.32 0-5.49 2.01-5.49 5.65v3.2h-3.7v4.2h3.7V31.5h4.54V21.5h3.4Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    name: "X (Twitter)",
    href: `https://x.com/${HANDLE}`,
    ring: "hover:ring-sky-400/50",
    icon: (
      <svg viewBox="0 0 40 40" className="w-9 h-9 block" aria-hidden="true">
        <defs>
          <linearGradient id="x-grad-footer" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#0284C7" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="url(#x-grad-footer)" />
        <path
          d="M25.4 12.2h2.75l-6 6.86 7.06 9.34h-5.53l-4.33-5.67-4.96 5.67h-2.75l6.42-7.34-6.77-8.86h5.67l3.92 5.18 4.52-5.18Zm-.97 14.55h1.52l-9.84-13h-1.63l9.95 13Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    name: "LinkedIn",
    href: `https://linkedin.com/company/${HANDLE}`,
    ring: "hover:ring-blue-500/50",
    icon: (
      <svg viewBox="0 0 40 40" className="w-9 h-9 block" aria-hidden="true">
        <defs>
          <linearGradient id="li-grad-footer" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0A78C2" />
            <stop offset="100%" stopColor="#004E8C" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="url(#li-grad-footer)" />
        <circle cx="13.5" cy="13.2" r="2.15" fill="#FFFFFF" />
        <rect x="11.65" y="17.1" width="3.7" height="11.6" rx="0.7" fill="#FFFFFF" />
        <path
          d="M17.85 17.1h3.54v1.6h.05c.5-.94 1.7-1.93 3.5-1.93 3.74 0 4.43 2.46 4.43 5.66v6.27h-3.7v-5.56c0-1.33-.02-3.03-1.85-3.03-1.85 0-2.14 1.45-2.14 2.94v5.65h-3.83V17.1Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    name: "Telegram",
    href: `https://t.me/${HANDLE}`,
    ring: "hover:ring-cyan-400/50",
    icon: (
      <svg viewBox="0 0 40 40" className="w-9 h-9 block" aria-hidden="true">
        <defs>
          <linearGradient id="tg-grad-footer" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#37AEE2" />
            <stop offset="100%" stopColor="#1E96C8" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="url(#tg-grad-footer)" />
        <path
          d="M28.9 12.15c.26-1.08-.4-1.5-1.12-1.22L10.35 17.65c-1.18.47-1.16 1.14-.2 1.44l4.46 1.39 10.35-6.53c.49-.3.94-.13.57.19l-8.38 7.56-.32 4.63c.47 0 .68-.21.94-.46l2.26-2.2 4.7 3.47c.87.48 1.49.23 1.7-.8l2.47-14.19Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
];

const FooterSocialIcons = ({ contactEmail, contactPhone }) => {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        {SOCIAL_LINKS.map((item) => (
          <a
            key={item.name}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${item.name} — @${HANDLE}`}
            title={`@${HANDLE} on ${item.name}`}
            className={`inline-flex rounded-[11px] shadow-sm ring-2 ring-transparent transition-all duration-200 hover:-translate-y-0.5 hover:scale-105 hover:shadow-md active:scale-95 ${item.ring}`}
          >
            {item.icon}
          </a>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          @{HANDLE}
        </span>
        {contactEmail && (
          <>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <a
              href={`mailto:${contactEmail}`}
              className="inline-flex items-center gap-1.5 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              {contactEmail}
            </a>
          </>
        )}
        {contactPhone && (
          <>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <a
              href={`tel:${contactPhone.replace(/\s+/g, "")}`}
              className="inline-flex items-center gap-1.5 font-medium hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <Phone className="w-3.5 h-3.5 shrink-0" />
              {contactPhone}
            </a>
          </>
        )}
      </div>
    </div>
  );
};

export default FooterSocialIcons;
