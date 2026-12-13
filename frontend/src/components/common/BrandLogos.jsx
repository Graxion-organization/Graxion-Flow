import React, { useId } from "react";

export const WhatsAppLogo = ({ className = "w-6 h-6" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 40" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5FFC7B" />
          <stop offset="100%" stopColor="#1EBE57" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
      <path
        fill="#FFFFFF"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M20.02 9C13.95 9 9.02 13.86 9.02 19.86c0 2.09.6 4.13 1.73 5.88L9.6 30.8l5.25-1.36a11.03 11.03 0 0 0 5.17 1.29h.01c6.07 0 10.99-4.86 10.99-10.86C31.02 13.86 26.09 9 20.02 9Zm0 19.86h-.01a9.13 9.13 0 0 1-4.64-1.26l-.33-.2-3.12.81.83-3.01-.22-.34a8.96 8.96 0 0 1-1.41-4.85c0-4.97 4.08-9.01 9.1-9.01 2.43 0 4.71.93 6.43 2.64a8.93 8.93 0 0 1 2.66 6.37c0 4.97-4.08 9.01-9.1 9.01Zm4.99-6.75c-.27-.14-1.62-.79-1.87-.88-.25-.09-.43-.14-.62.13-.18.27-.71.88-.87 1.07-.16.18-.32.2-.59.07-.27-.14-1.15-.42-2.2-1.34-.81-.72-1.36-1.6-1.52-1.87-.16-.27-.02-.42.12-.55.12-.12.27-.32.41-.48.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.48-.07-.14-.62-1.47-.84-2.02-.22-.53-.45-.46-.62-.47h-.53c-.18 0-.48.07-.73.34-.25.27-.96.93-.96 2.26s.98 2.62 1.12 2.8c.14.18 1.93 2.92 4.68 4.09.65.28 1.16.45 1.56.57.66.21 1.25.18 1.72.11.53-.08 1.62-.66 1.85-1.29.23-.63.23-1.18.16-1.29-.07-.11-.25-.18-.53-.32Z"
      />
    </svg>
  );
};

export const InstagramLogo = ({ className = "w-6 h-6" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 40" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#FDF497" />
          <stop offset="5%" stopColor="#FDF497" />
          <stop offset="45%" stopColor="#FD5949" />
          <stop offset="60%" stopColor="#D6249F" />
          <stop offset="90%" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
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
      <circle cx="20" cy="20" r="4.5" fill="none" stroke="#FFFFFF" strokeWidth="2.3" />
      <circle cx="25.4" cy="14.6" r="1.35" fill="#FFFFFF" />
    </svg>
  );
};

export const FacebookLogo = ({ className = "w-6 h-6" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 40" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#18ACFE" />
          <stop offset="100%" stopColor="#0163E0" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
      <path
        d="M25.2 21.5l.65-4.2h-4.05v-2.72c0-1.15.56-2.27 2.37-2.27H26V8.73s-1.66-.28-3.25-.28c-3.32 0-5.49 2.01-5.49 5.65v3.2h-3.7v4.2h3.7V31.5h4.54V21.5h3.4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
};

export const TelegramLogo = ({ className = "w-6 h-6" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 40" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#37AEE2" />
          <stop offset="100%" stopColor="#1E96C8" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
      <path
        d="M28.9 12.15c.26-1.08-.4-1.5-1.12-1.22L10.35 17.65c-1.18.47-1.16 1.14-.2 1.44l4.46 1.39 10.35-6.53c.49-.3.94-.13.57.19l-8.38 7.56-.32 4.63c.47 0 .68-.21.94-.46l2.26-2.2 4.7 3.47c.87.48 1.49.23 1.7-.8l2.47-14.19Z"
        fill="#FFFFFF"
      />
    </svg>
  );
};

export const YouTubeLogo = ({ className = "w-6 h-6" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 40" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FF1A1A" />
          <stop offset="100%" stopColor="#CC0000" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
      <path
        d="M30.4 15.1a2.7 2.7 0 0 0-1.9-1.9C26.8 12.7 20 12.7 20 12.7s-6.8 0-8.5.5a2.7 2.7 0 0 0-1.9 1.9C9.1 16.8 9.1 20 9.1 20s0 3.2.5 4.9a2.7 2.7 0 0 0 1.9 1.9c1.7.5 8.5.5 8.5.5s6.8 0 8.5-.5a2.7 2.7 0 0 0 1.9-1.9c.5-1.7.5-4.9.5-4.9s0-3.2-.5-4.9Z"
        fill="#FFFFFF"
      />
      <polygon points="17.8,16.8 23.6,20 17.8,23.2" fill="#FF0000" />
    </svg>
  );
};

export const LinkedInLogo = ({ className = "w-6 h-6" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 40" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0A78C2" />
          <stop offset="100%" stopColor="#004E8C" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
      <circle cx="13.5" cy="13.2" r="2.15" fill="#FFFFFF" />
      <rect x="11.65" y="17.1" width="3.7" height="11.6" rx="0.7" fill="#FFFFFF" />
      <path
        d="M17.85 17.1h3.54v1.6h.05c.5-.94 1.7-1.93 3.5-1.93 3.74 0 4.43 2.46 4.43 5.66v6.27h-3.7v-5.56c0-1.33-.02-3.03-1.85-3.03-1.85 0-2.14 1.45-2.14 2.94v5.65h-3.83V17.1Z"
        fill="#FFFFFF"
      />
    </svg>
  );
};

export const MetaLogo = ({ className = "w-5 h-5" }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 40 28" className={`${className} shrink-0 block`} aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#0081FB" />
          <stop offset="50%" stopColor="#0064E0" />
          <stop offset="100%" stopColor="#0081FB" />
        </linearGradient>
      </defs>
      <path
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11.2 6.5c-4.3 0-7.7 4.4-7.7 9.1 0 3.7 2.2 6.1 5.1 6.1 3.4 0 5.9-3.1 9.1-8.5l2.3-3.9c2.9-4.7 5.6-6.8 8.7-6.8 4.3 0 7.8 4.4 7.8 9.2 0 4.6-2.8 10-7.5 10-3.3 0-5.7-2.6-8.6-7.6l-2.3-3.8c-2.5-4-4.7-3.8-6.9-3.8Z"
      />
    </svg>
  );
};

export const BRAND_LOGO_MAP = {
  whatsapp: WhatsAppLogo,
  "whatsapp business": WhatsAppLogo,
  instagram: InstagramLogo,
  facebook: FacebookLogo,
  telegram: TelegramLogo,
  youtube: YouTubeLogo,
  linkedin: LinkedInLogo,
  meta: MetaLogo,
};

export const BrandLogo = ({ name, className = "w-6 h-6" }) => {
  const key = (name || "").toLowerCase().trim();
  const Component = BRAND_LOGO_MAP[key];
  if (!Component) return null;
  return <Component className={className} />;
};
