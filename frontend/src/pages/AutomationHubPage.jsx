import React from 'react';
import { Youtube, Instagram, Facebook, Linkedin } from 'lucide-react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';

const PLATFORM_TABS = [
  { key: 'instagram', label: 'Instagram', icon: Instagram },
  { key: 'youtube', label: 'YouTube', icon: Youtube },
  { key: 'facebook', label: 'Facebook', icon: Facebook },
  { key: 'linkedin', label: 'LinkedIn', icon: Linkedin },
];

export default function AutomationHubPage() {
  const navigate = useNavigate();
  const location = useLocation();

  // Extract active platform cleanly even with trailing slashes
  const segments = location.pathname.split('/').filter(Boolean);
  const candidate = segments[segments.length - 1];
  const activePlatform = PLATFORM_TABS.some((t) => t.key === candidate) ? candidate : 'instagram';

  return (
    <div className="absolute inset-0 flex flex-col bg-slate-50 dark:bg-[#0b101e] animate-fade-in z-10">
      <div className="px-2 sm:px-4 lg:px-6 pt-2 sm:pt-3 lg:pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-2.5 shrink-0">
        <p className="hidden sm:block text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Manage automated comment replies and DMs across connected social platforms.
        </p>

        <div
          className="flex items-center gap-1 p-1 rounded-xl border overflow-x-auto w-full sm:w-auto shrink-0 bg-white border-slate-200 dark:bg-[#151b2b] dark:border-white/10 no-scrollbar"
          role="tablist"
          aria-label="Social automation platform switcher"
        >
          {PLATFORM_TABS.map(({ key, label, icon: Icon }) => {
            const active = activePlatform === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => navigate(`/app/automation/${key}`)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#FF6A00] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <Icon size={15} />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col px-2 sm:px-4 lg:px-6 pb-2 sm:pb-4 lg:pb-6">
        <Outlet />
      </div>
    </div>
  );
}
