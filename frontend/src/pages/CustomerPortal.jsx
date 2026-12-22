import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, MessageSquare, ToggleRight, XCircle } from 'lucide-react';

export default function CustomerPortal() {
  const [optIn, setOptIn] = useState(true);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-neutral-900 text-slate-900 dark:text-white flex justify-center items-center p-3 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-2xl w-full bg-white dark:bg-neutral-800 rounded-2xl border border-slate-200 dark:border-neutral-700 overflow-hidden shadow-xl dark:shadow-2xl"
      >
        <div className="p-5 sm:p-8 border-b border-slate-200 dark:border-neutral-700 bg-slate-50/70 dark:bg-neutral-800/50">
          <div className="w-14 h-14 sm:w-16 sm:h-16 bg-blue-50 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center mb-4 sm:mb-6 border border-blue-200 dark:border-blue-500/30">
            <Shield className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold bg-gradient-to-r from-slate-900 to-slate-600 dark:from-white dark:to-neutral-400 bg-clip-text text-transparent">
            Privacy Portal
          </h1>
          <p className="text-slate-600 dark:text-neutral-400 text-sm mt-1 sm:mt-2">Manage your communication preferences and data.</p>
        </div>

        <div className="p-5 sm:p-8 space-y-6 sm:space-y-8">
          <div className="space-y-4">
            <h2 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-slate-500 dark:text-neutral-400" />
              Communication Preferences
            </h2>
            <div className="bg-slate-50 dark:bg-neutral-900 p-4 sm:p-6 rounded-xl border border-slate-200 dark:border-neutral-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-medium text-base sm:text-lg text-slate-900 dark:text-white">WhatsApp Updates</h3>
                <p className="text-slate-600 dark:text-neutral-400 text-xs sm:text-sm mt-1">Receive order updates, alerts, and promotional messages on WhatsApp.</p>
              </div>
              <button
                onClick={() => setOptIn(!optIn)}
                aria-label="Toggle WhatsApp Updates"
                className={`p-2 rounded-full transition-colors self-end sm:self-center shrink-0 ${optIn ? 'text-emerald-600 dark:text-green-400 bg-emerald-100 dark:bg-green-400/10' : 'text-slate-400 dark:text-neutral-500 bg-slate-200 dark:bg-neutral-800'}`}
              >
                <ToggleRight className={`w-8 h-8 ${optIn ? '' : 'rotate-180'}`} />
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-xl font-semibold flex items-center gap-2 text-red-600 dark:text-red-400">
              <XCircle className="w-5 h-5" />
              Data Deletion
            </h2>
            <div className="bg-red-50 dark:bg-red-500/10 p-6 rounded-xl border border-red-200 dark:border-red-500/20">
              <h3 className="font-medium text-lg text-red-700 dark:text-red-400">Request Account Deletion</h3>
              <p className="text-red-700/80 dark:text-red-400/80 text-sm mt-1 mb-4">Permanently delete your profile and all associated conversation history from our systems.</p>
              <button className="px-4 py-2 bg-red-600 hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600 text-white rounded-lg transition-colors text-sm font-medium">
                Submit Deletion Request
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
