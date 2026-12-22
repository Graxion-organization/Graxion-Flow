import React, { useState, useEffect, useCallback } from 'react';
import { confirmAction } from '../../../components/common/ConfirmDialog';
import { Download, Search, Trash2, Eye, X, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formBotApi } from '../services/formBotApi';

const asArray = (val) => (Array.isArray(val) ? val : []);

export default function SubmissionsPanel({ forms = [] }) {
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [formFilter, setFormFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [activeSubmission, setActiveSubmission] = useState(null);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (formFilter) params.formId = formFilter;
      if (statusFilter) params.status = statusFilter;
      if (search.trim()) params.search = search.trim();
      const res = await formBotApi.listSubmissions(params);
      setSubmissions(asArray(res.data?.data?.submissions));
    } catch {
      toast.error('Failed to load submissions');
    } finally {
      setLoading(false);
    }
  }, [formFilter, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(loadSubmissions, 250);
    return () => clearTimeout(t);
  }, [loadSubmissions]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = {};
      if (formFilter) params.formId = formFilter;
      if (statusFilter) params.status = statusFilter;
      const res = await formBotApi.exportSubmissionsCsv(params);
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `telegram-form-submissions.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('CSV exported');
    } catch {
      toast.error('Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  const handleStatusChange = async (id, nextStatus) => {
    try {
      const res = await formBotApi.updateSubmission(id, { status: nextStatus });
      const updated = res.data?.data?.submission;
      setSubmissions((prev) => prev.map((s) => (s._id === id ? { ...s, status: nextStatus } : s)));
      if (activeSubmission?._id === id && updated) setActiveSubmission(updated);
      toast.success('Status updated');
    } catch {
      toast.error('Failed to update status');
    }
  };

  const handleDelete = async (id) => {
    if (!(await confirmAction('Delete this submission permanently?'))) return;
    try {
      await formBotApi.deleteSubmission(id);
      setSubmissions((prev) => prev.filter((s) => s._id !== id));
      if (activeSubmission?._id === id) setActiveSubmission(null);
      toast.success('Submission deleted');
    } catch {
      toast.error('Failed to delete submission');
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user or answers..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/35"
            />
          </div>
          <select
            value={formFilter}
            onChange={(e) => setFormFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="">All Forms</option>
            {forms.map((f) => (
              <option key={f._id} value={f._id}>
                {f.title}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="">All Statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={exporting}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
        >
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          Export CSV
        </button>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] overflow-hidden">
        {loading ? (
          <div className="p-10 flex justify-center">
            <Loader2 size={22} className="animate-spin text-[#FF6A00]" />
          </div>
        ) : submissions.length === 0 ? (
          <div className="p-12 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No submissions yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Completed Telegram form responses will appear here and can be exported as CSV.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-white/[0.02]">
                  <th className="px-4 py-3">Form</th>
                  <th className="px-4 py-3">Telegram User</th>
                  <th className="px-4 py-3">Answers</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Submitted</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5 text-xs">
                {submissions.map((sub) => (
                  <tr key={sub._id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {sub.formTitle}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {sub.telegramFirstName || 'User'}
                      {sub.telegramUsername ? ` · @${sub.telegramUsername}` : ''}
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {(sub.answers || [])
                        .slice(0, 2)
                        .map((a) => `${a.label}: ${a.displayValue}`)
                        .join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <select
                        value={sub.status || 'new'}
                        onChange={(e) => handleStatusChange(sub._id, e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-transparent text-xs text-slate-700 dark:text-slate-200"
                      >
                        <option value="new">New</option>
                        <option value="reviewed">Reviewed</option>
                        <option value="archived">Archived</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {sub.submittedAt ? new Date(sub.submittedAt).toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setActiveSubmission(sub)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                        aria-label="View submission"
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(sub._id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                        aria-label="Delete submission"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Submission Detail Modal */}
      {activeSubmission && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setActiveSubmission(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {activeSubmission.formTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeSubmission.telegramFirstName || 'User'}
                  {activeSubmission.telegramUsername ? ` · @${activeSubmission.telegramUsername}` : ''}
                  {` · ID ${activeSubmission.telegramUserId}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubmission(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-white/5">
              {(activeSubmission.answers || []).map((ans) => (
                <div key={ans.fieldId} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{ans.label}</p>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                    {ans.displayValue || '—'}
                  </p>
                </div>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveSubmission(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
