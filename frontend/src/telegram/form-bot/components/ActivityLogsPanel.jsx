import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formBotApi } from '../services/formBotApi';

const asArray = (val) => (Array.isArray(val) ? val : []);

const ACTION_OPTIONS = [
  { value: '', label: 'All Events' },
  { value: 'form_created', label: 'Form Created' },
  { value: 'form_updated', label: 'Form Updated' },
  { value: 'form_published', label: 'Form Published' },
  { value: 'form_unpublished', label: 'Form Unpublished' },
  { value: 'form_deleted', label: 'Form Deleted' },
  { value: 'config_updated', label: 'Settings Updated' },
  { value: 'session_started', label: 'Session Started' },
  { value: 'session_restarted', label: 'Session Restarted' },
  { value: 'session_cancelled', label: 'Session Cancelled' },
  { value: 'validation_failed', label: 'Validation Failed' },
  { value: 'submission_created', label: 'Submission Created' },
  { value: 'submission_exported', label: 'CSV Exported' },
  { value: 'webhook_error', label: 'Webhook Error' },
];

export default function ActivityLogsPanel() {
  const [logs, setLogs] = useState([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = actionFilter ? { action: actionFilter } : {};
      const res = await formBotApi.listLogs(params);
      setLogs(asArray(res.data?.data?.logs));
    } catch {
      toast.error('Failed to load activity logs');
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-xs text-slate-700 dark:text-slate-200"
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] overflow-hidden">
        {loading ? (
          <div className="p-10 flex justify-center">
            <Loader2 size={20} className="animate-spin text-[#FF6A00]" />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No Form Bot activity recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-white/[0.02]">
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Message</th>
                  <th className="px-4 py-3">Telegram User</th>
                  <th className="px-4 py-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5 text-xs">
                {logs.map((log) => (
                  <tr key={log._id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {String(log.action || '').replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{log.message}</td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {log.telegramUsername ? `@${log.telegramUsername}` : log.telegramUserId || 'Dashboard'}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
