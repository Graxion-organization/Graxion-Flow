import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Edit3,
  Eye,
  Copy,
  Trash2,
  Globe,
  EyeOff,
  Loader2,
  FileText,
  Inbox,
  Settings,
  ScrollText,
  AlertCircle,
  X,
  Link2,
  Power,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useFormBotData } from '../hooks/useFormBot';
import { formBotApi } from '../services/formBotApi';
import FormBuilder from '../components/FormBuilder';
import FormPreview from '../components/FormPreview';
import SubmissionsPanel from '../components/SubmissionsPanel';
import FormBotSettingsPanel from '../components/FormBotSettingsPanel';
import ActivityLogsPanel from '../components/ActivityLogsPanel';

const SUB_TABS = [
  { id: 'forms', label: 'Forms', icon: FileText },
  { id: 'submissions', label: 'Submissions', icon: Inbox },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'logs', label: 'Activity Logs', icon: ScrollText },
];

const STATUS_LABEL = {
  published: 'Published',
  draft: 'Draft',
  archived: 'Archived',
};

const STATUS_TEXT_CLASS = {
  published: 'text-emerald-600 dark:text-emerald-400',
  draft: 'text-amber-600 dark:text-amber-400',
  archived: 'text-slate-500 dark:text-slate-400',
};

export default function FormBotDashboardPage({ onOpenBotManagement }) {
  const { overview, bots, forms, config, setConfig, loading, refreshAll } = useFormBotData();

  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    const tab = searchParams.get('tab');
    return SUB_TABS.some((t) => t.id === tab) ? tab : 'forms';
  });
  const [editingForm, setEditingForm] = useState(null);
  const [isBuilderOpen, setIsBuilderOpen] = useState(() => searchParams.get('new') === '1');
  const [previewForm, setPreviewForm] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busyFormId, setBusyFormId] = useState(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [enablingBot, setEnablingBot] = useState(false);
  const [togglingFormOnly, setTogglingFormOnly] = useState(false);

  // Sync deep-link query params (?tab=submissions, ?new=1, or ?form=<id>) from Create / Cmd+K / notifications
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const newParam = searchParams.get('new');
    const formParam = searchParams.get('form');
    if (tabParam && SUB_TABS.some((t) => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
    if (newParam === '1') {
      setEditingForm(null);
      setIsBuilderOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    } else if (formParam && forms.length > 0) {
      const targetForm = forms.find((f) => String(f._id) === String(formParam));
      if (targetForm) {
        setActiveTab('forms');
        setEditingForm(targetForm);
        setIsBuilderOpen(true);
      }
      const next = new URLSearchParams(searchParams);
      next.delete('form');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, forms]);

  const filteredForms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return forms.filter((f) => {
      if (statusFilter && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (f.title || '').toLowerCase().includes(q) ||
        (f.triggerCommand || '').toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q)
      );
    });
  }, [forms, search, statusFilter]);

  const openCreateBuilder = () => {
    setEditingForm(null);
    setIsBuilderOpen(true);
  };

  const openEditBuilder = (form) => {
    setEditingForm(form);
    setIsBuilderOpen(true);
  };

  const handleSaveForm = async (payload) => {
    try {
      if (payload._id) {
        await formBotApi.updateForm(payload._id, payload);
        toast.success(
          payload.status === 'published' ? 'Form updated and published' : 'Form updated'
        );
      } else {
        await formBotApi.createForm(payload);
        toast.success(
          payload.status === 'published' ? 'Form created and published' : 'Form created'
        );
      }
      setIsBuilderOpen(false);
      setEditingForm(null);
      await refreshAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save form');
      throw err;
    }
  };

  const handleTogglePublish = async (form) => {
    const nextStatus = form.status === 'published' ? 'draft' : 'published';
    setBusyFormId(form._id);
    try {
      await formBotApi.togglePublish(form._id, nextStatus);
      if (nextStatus === 'published' && config && !config.enabled) {
        toast.success('Form published! Click Enable Form Bot above to receive Telegram responses.');
      } else {
        toast.success(nextStatus === 'published' ? 'Form published' : 'Form unpublished (moved to Draft)');
      }
      await refreshAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update form status');
    } finally {
      setBusyFormId(null);
    }
  };

  const handleEnableFormBot = async () => {
    setEnablingBot(true);
    try {
      const res = await formBotApi.updateConfig({ enabled: true });
      if (res.data?.data?.config) {
        setConfig(res.data.data.config);
      }
      toast.success(`Form Bot enabled! Send ${config?.entryCommand || '/forms'} on Telegram to test.`);
      await refreshAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not enable Form Bot');
    } finally {
      setEnablingBot(false);
    }
  };

  const handleToggleFormOnly = async () => {
    const nextVal = !Boolean(config?.formOnlyMode);
    setTogglingFormOnly(true);
    try {
      const res = await formBotApi.updateConfig({
        formOnlyMode: nextVal,
        ...(nextVal ? { enabled: true } : {}),
      });
      if (res.data?.data?.config) {
        setConfig(res.data.data.config);
      }
      toast.success(
        nextVal
          ? 'Form-Only Mode ON: AI replies stopped. Send /start on Telegram to open the form.'
          : 'Form-Only Mode OFF: Normal bot replies resumed.'
      );
      await refreshAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update Form-Only Mode');
    } finally {
      setTogglingFormOnly(false);
    }
  };

  const handleCopyFormLink = async (form) => {
    const assignedBotObj =
      typeof form.telegramAccount === 'object' && form.telegramAccount
        ? form.telegramAccount
        : bots.find((b) => String(b._id) === String(config?.telegramAccount || '')) || bots[0];
    if (!assignedBotObj?.botUsername || !form.slug) {
      toast.error('Connect a Telegram bot first to generate a share link.');
      return;
    }
    const cleanUser = String(assignedBotObj.botUsername).replace(/^@+/, '');
    const url = `https://t.me/${cleanUser}?start=form_${form.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Telegram form link copied!');
    } catch {
      toast.success(`Link: ${url}`);
    }
  };

  const handleDuplicate = async (form) => {
    setBusyFormId(form._id);
    try {
      await formBotApi.duplicateForm(form._id);
      toast.success('Form duplicated');
      await refreshAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not duplicate form');
    } finally {
      setBusyFormId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await formBotApi.deleteForm(deleteTarget._id);
      toast.success('Form deleted');
      setDeleteTarget(null);
      await refreshAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not delete form');
    } finally {
      setDeleting(false);
    }
  };

  if (isBuilderOpen) {
    return (
      <FormBuilder
        initialForm={editingForm}
        bots={bots}
        onSave={handleSaveForm}
        onCancel={() => {
          setIsBuilderOpen(false);
          setEditingForm(null);
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10">
        <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full" aria-label="Form Bot sections">
          {SUB_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  const next = new URLSearchParams(searchParams);
                  if (id === 'forms') next.delete('tab');
                  else next.set('tab', id);
                  setSearchParams(next, { replace: true });
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#FF6A00] text-[#FF6A00]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon size={15} />
                {label}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={openCreateBuilder}
          className="inline-flex items-center gap-2 px-4 py-2 mb-2 rounded-xl bg-[#FF6A00] hover:bg-[#e55f00] text-white text-sm font-semibold transition-colors shrink-0"
        >
          <Plus size={16} />
          Create Form
        </button>
      </div>

      {/* Calm notice if no Telegram bot is connected yet */}
      {!loading && bots.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 text-sm text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle size={16} className="shrink-0" />
            <span>
              No connected Telegram bot found yet. Form Bot reuses your existing Telegram connection securely without asking for credentials again.
            </span>
          </div>
          {onOpenBotManagement && (
            <button
              type="button"
              onClick={onOpenBotManagement}
              className="text-xs font-semibold underline underline-offset-2 hover:opacity-80 shrink-0"
            >
              Open Bot Management
            </button>
          )}
        </div>
      )}

      {/* Calm action notice when Form Bot is disabled so users know why /forms does not reply */}
      {!loading && bots.length > 0 && config && !config.enabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 text-sm text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <Power size={16} className="shrink-0" />
            <span>
              Form Bot is currently paused. Enable it to respond to{' '}
              <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20">
                {config.entryCommand || '/forms'}
              </code>{' '}
              and form trigger commands on Telegram.
            </span>
          </div>
          <button
            type="button"
            onClick={handleEnableFormBot}
            disabled={enablingBot}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#FF6A00] hover:bg-[#e55f00] text-white text-xs font-semibold disabled:opacity-60 shrink-0"
          >
            {enablingBot && <Loader2 size={13} className="animate-spin" />}
            Enable Form Bot
          </button>
        </div>
      )}

      {/* Quick Form-Only Mode Toggle Bar */}
      {!loading && bots.length > 0 && config && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827]">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Form-Only Mode (No AI replies)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {config.formOnlyMode
                ? 'Active — AI replies are off. Sending /start on Telegram opens your form again; other messages stay silent and go to Inbox.'
                : 'Turn on to stop AI replies on this Telegram bot so only /start and form commands respond.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(config.formOnlyMode)}
            aria-label="Toggle Form-Only Mode"
            disabled={togglingFormOnly}
            onClick={handleToggleFormOnly}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/40 ${
              config.formOnlyMode ? 'bg-[#FF6A00]' : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                config.formOnlyMode ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      )}

      {/* Forms Tab */}
      {activeTab === 'forms' && (
        <div className="space-y-6">
          {/* Single-elevation metrics strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-white/10 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827]">
            {[
              { label: 'Total Forms', value: overview.totalForms ?? forms.length },
              {
                label: 'Published',
                value:
                  overview.publishedForms ??
                  forms.filter((f) => f.status === 'published').length,
              },
              { label: 'Submissions', value: overview.totalSubmissions ?? 0 },
              { label: 'Active Sessions', value: overview.activeSessions ?? 0 },
            ].map((stat) => (
              <div key={stat.label} className="px-5 py-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {stat.label}
                </p>
                <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          {/* Search & Status filter */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search forms or trigger command..."
                className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/30 focus:border-[#FF6A00]"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/30"
              >
                <option value="">All Statuses</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {/* Forms table/list */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] overflow-hidden">
            {loading ? (
              <div className="flex items-center justify-center py-16 text-slate-500 dark:text-slate-400">
                <Loader2 size={20} className="animate-spin mr-2" />
                <span className="text-sm">Loading forms...</span>
              </div>
            ) : filteredForms.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <FileText size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {forms.length === 0 ? 'No forms yet' : 'No matching forms'}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  {forms.length === 0
                    ? 'Create your first structured Telegram form to collect responses step by step with inline buttons and validation.'
                    : 'Try adjusting your search or status filter.'}
                </p>
                {forms.length === 0 && (
                  <button
                    type="button"
                    onClick={openCreateBuilder}
                    className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF6A00] hover:bg-[#e55f00] text-white text-sm font-semibold transition-colors"
                  >
                    <Plus size={16} />
                    Create Your First Form
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-5">Form</th>
                      <th className="py-3 px-4">Command</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Fields</th>
                      <th className="py-3 px-4 text-right">Submissions</th>
                      <th className="py-3 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/10 text-sm">
                    {filteredForms.map((form) => {
                      const isBusy = busyFormId === form._id;
                      const assignedBot =
                        typeof form.telegramAccount === 'object' && form.telegramAccount
                          ? form.telegramAccount.botUsername
                            ? `@${form.telegramAccount.botUsername}`
                            : form.telegramAccount.botName
                          : null;

                      return (
                        <tr
                          key={form._id}
                          className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                        >
                          <td className="py-3.5 px-5 max-w-xs">
                            <button
                              type="button"
                              onClick={() => openEditBuilder(form)}
                              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#FF6A00] transition-colors text-left"
                            >
                              {form.title}
                            </button>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {assignedBot ? `${assignedBot}` : 'Default workspace bot'}
                              {form.description ? ` · ${form.description}` : ''}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                            {form.triggerCommand || '—'}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`text-xs font-medium ${
                                STATUS_TEXT_CLASS[form.status] || STATUS_TEXT_CLASS.draft
                              }`}
                            >
                              {STATUS_LABEL[form.status] || 'Draft'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right tabular-nums text-slate-700 dark:text-slate-300">
                            {Array.isArray(form.fields) ? form.fields.length : 0}
                          </td>
                          <td className="py-3.5 px-4 text-right tabular-nums text-slate-700 dark:text-slate-300">
                            {form.submissionCount ?? 0}
                          </td>
                          <td className="py-3.5 px-5">
                            <div className="flex items-center justify-end gap-1">
                              {form.status === 'published' && bots.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyFormLink(form)}
                                  title="Copy Telegram deep link"
                                  className="p-2 rounded-lg text-slate-500 hover:text-[#FF6A00] dark:text-slate-400 dark:hover:text-[#FF6A00] hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                                >
                                  <Link2 size={15} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPreviewForm(form)}
                                title="Preview in Telegram simulator"
                                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                              >
                                <Eye size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditBuilder(form)}
                                title="Edit form"
                                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePublish(form)}
                                disabled={isBusy}
                                title={form.status === 'published' ? 'Unpublish' : 'Publish'}
                                className="p-2 rounded-lg text-slate-500 hover:text-[#FF6A00] dark:text-slate-400 dark:hover:text-[#FF6A00] hover:bg-slate-100 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : form.status === 'published' ? (
                                  <EyeOff size={15} />
                                ) : (
                                  <Globe size={15} />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicate(form)}
                                disabled={isBusy}
                                title="Duplicate form"
                                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
                              >
                                <Copy size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(form)}
                                disabled={isBusy}
                                title="Delete form"
                                className="p-2 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-50"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Submissions Tab */}
      {activeTab === 'submissions' && <SubmissionsPanel forms={forms} />}

      {/* Settings Tab */}
      {activeTab === 'settings' && (
        <FormBotSettingsPanel
          config={config}
          bots={bots}
          forms={forms}
          onSaved={(updated) => {
            if (updated) setConfig(updated);
            refreshAll();
          }}
        />
      )}

      {/* Activity Logs Tab */}
      {activeTab === 'logs' && <ActivityLogsPanel />}

      {/* Preview Modal */}
      {previewForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Form preview"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] overflow-hidden shadow-2xl">
            <FormPreview form={previewForm} onClose={() => setPreviewForm(null)} />
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete form confirmation"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Delete Form
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Delete "{deleteTarget.title}" and its active sessions? Existing submissions remain stored until manually removed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold disabled:opacity-60"
              >
                {deleting && <Loader2 size={14} className="animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
