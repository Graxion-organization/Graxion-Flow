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
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Telegram
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isFormBot
              ? 'Structured, step-by-step Telegram forms powered by deterministic logic.'
              : 'Manage your connected Telegram bots, credentials, and webhook configuration.'}
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827]"
          role="tablist"
          aria-label="Telegram module switcher"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isFormBot}
            onClick={() => switchSection('bot-management')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              !isFormBot
                ? 'bg-[#FF6A00] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Bot size={15} />
            Bot Management
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isFormBot}
            onClick={() => switchSection('form-bot')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              isFormBot
                ? 'bg-[#FF6A00] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <ClipboardList size={15} />
            Form Bot
          </button>
        </div>
      </header>

      {isFormBot ? (
        <FormBotDashboardPage onOpenBotManagement={() => switchSection('bot-management')} />
      ) : (
        <TelegramPage />
      )}
    </div>
  );
}
