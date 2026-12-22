import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Bot, ClipboardList } from 'lucide-react';
import TelegramPage from '../pages/TelegramPage';
import FormBotDashboardPage from './form-bot/pages/FormBotDashboardPage';

/**
 * Telegram integration hub separating the existing Bot Management module
 * from the new independent Form Bot module.
 */
export default function TelegramHubPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const isFormBot = location.pathname.includes('/form-bot');

  const switchSection = (section) => {
    navigate(`/app/telegram/${section}`);
  };

  return (
    <div className="p-2 sm:p-4 lg:p-6 max-w-7xl mx-auto space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {isFormBot
            ? 'Structured, step-by-step Telegram forms powered by deterministic logic.'
            : 'Manage your connected Telegram bots, credentials, and webhook configuration.'}
        </p>

        <div
          className="inline-flex items-center p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] self-start sm:self-auto shrink-0"
          role="tablist"
          aria-label="Telegram module switcher"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isFormBot}
            onClick={() => switchSection('bot-management')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              !isFormBot
                ? 'bg-[#FF6A00] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Bot size={14} />
            Bot Management
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isFormBot}
            onClick={() => switchSection('form-bot')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              isFormBot
                ? 'bg-[#FF6A00] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <ClipboardList size={14} />
            Form Bot
          </button>
        </div>
      </div>

      {isFormBot ? (
        <FormBotDashboardPage onOpenBotManagement={() => switchSection('bot-management')} />
      ) : (
        <TelegramPage />
      )}
    </div>
  );
}
