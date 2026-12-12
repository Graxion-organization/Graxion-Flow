import React, { useState, useEffect, useMemo } from 'react';
import {
  Megaphone,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Send,
  AlertCircle,
  Search,
  CheckSquare,
  Square,
  Plus,
  X,
  Phone,
  Users,
  ListChecks,
} from 'lucide-react';
import { templateAPI, contactGroupAPI, whatsappAPI, broadcastAPI, contactAPI } from '../services/api';
import toast from 'react-hot-toast';
import FailedMessagesModal from '../components/broadcasts/FailedMessagesModal';

const normalizePhone = (raw) => {
  const digits = String(raw || '').trim().replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
};

export default function BroadcastPage() {
  const [templates, setTemplates] = useState([]);
  const [groups, setGroups] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [totalContacts, setTotalContacts] = useState(0);
  const [whatsappAccounts, setWhatsappAccounts] = useState([]);
  const [activeAccount, setActiveAccount] = useState(null);
  const [isDark, setIsDark] = useState((localStorage.getItem('app-theme') || 'dark') === 'dark');

  // Form states
  const [name, setName] = useState('');
  const [recipientMode, setRecipientMode] = useState('all'); // 'all' | 'group' | 'manual'
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedContactIds, setSelectedContactIds] = useState(() => new Set());
  const [contactSearch, setContactSearch] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [manualPhones, setManualPhones] = useState([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [sendType, setSendType] = useState('now'); // 'now' | 'later'
  const [scheduledAt, setScheduledAt] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [syncingWa, setSyncingWa] = useState(false);

  // Broadcast History states
  const [broadcasts, setBroadcasts] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [selectedBroadcastFailures, setSelectedBroadcastFailures] = useState(null);

  useEffect(() => {
    const sync = () => setIsDark((localStorage.getItem('app-theme') || 'dark') === 'dark');
    window.addEventListener('app-theme-change', sync);
    return () => window.removeEventListener('app-theme-change', sync);
  }, []);

  const loadData = async () => {
    try {
      setLoadingData(true);
      const [tplRes, grpRes, accRes, contactsRes] = await Promise.all([
        templateAPI.getAll(),
        contactGroupAPI.getAll(),
        whatsappAPI.getAll(),
        contactAPI.getAll({ limit: 500 }),
      ]);

      setTemplates(tplRes.data?.data?.templates || []);
      const fetchedGroups = grpRes.data?.data?.groups || [];
      setGroups(fetchedGroups);
      if (fetchedGroups.length > 0 && !selectedGroup) {
        setSelectedGroup(fetchedGroups[0]._id);
      }

      const fetchedContacts = contactsRes.data?.data?.contacts || [];
      setContacts(fetchedContacts);
      setTotalContacts(grpRes.data?.data?.totalContacts ?? contactsRes.data?.data?.total ?? fetchedContacts.length);

      const accounts = accRes.data?.data?.accounts || [];
      setWhatsappAccounts(accounts);
      if (accounts.length > 0) {
        setActiveAccount(accounts[0]);
      }
    } catch (err) {
      toast.error('Failed to load broadcast configurations');
      console.error(err);
    } finally {
      setLoadingData(false);
    }
  };

  const loadHistory = async () => {
    try {
      setLoadingHistory(true);
      const res = await broadcastAPI.getAll();
      setBroadcasts(res.data?.data?.broadcasts || []);
    } catch (err) {
      console.error('Failed to load broadcast history:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadData();
    loadHistory();
  }, []);

  const handleSyncWhatsApp = async () => {
    try {
      setSyncingWa(true);
      const { data } = await contactAPI.syncWhatsApp();
      toast.success(data?.message || 'WhatsApp contacts synced');
      const [contactsRes, grpRes] = await Promise.all([
        contactAPI.getAll({ limit: 500 }),
        contactGroupAPI.getAll(),
      ]);
      const fetchedContacts = contactsRes.data?.data?.contacts || [];
      setContacts(fetchedContacts);
      setGroups(grpRes.data?.data?.groups || []);
      setTotalContacts(grpRes.data?.data?.totalContacts ?? contactsRes.data?.data?.total ?? fetchedContacts.length);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to sync WhatsApp contacts');
    } finally {
      setSyncingWa(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q)
    );
  }, [contacts, contactSearch]);

  const toggleContact = (id) => {
    const key = String(id);
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      filteredContacts.forEach((c) => next.add(String(c._id)));
      return next;
    });
  };

  const addManualNumbers = () => {
    const parts = manualInput.split(/[\n,; ]+/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const valid = [];
    let invalid = 0;
    for (const part of parts) {
      const norm = normalizePhone(part);
      if (norm) valid.push(norm);
      else invalid++;
    }
    if (valid.length > 0) {
      setManualPhones((prev) => Array.from(new Set([...prev, ...valid])));
      setManualInput('');
    }
    if (invalid > 0) {
      toast.error(`${invalid} invalid number(s) skipped. Include country code (7–15 digits).`);
    }
  };

  const removeManualPhone = (phone) => {
    setManualPhones((prev) => prev.filter((p) => p !== phone));
  };

  const manualUniqueCount = useMemo(() => {
    const phones = new Set();
    contacts.forEach((c) => {
      if (selectedContactIds.has(String(c._id))) {
        const norm = normalizePhone(c.phone);
        if (norm) phones.add(norm);
      }
    });
    manualPhones.forEach((p) => phones.add(p));
    return Math.max(phones.size, selectedContactIds.size);
  }, [contacts, selectedContactIds, manualPhones]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!name.trim()) return toast.error('Please enter a campaign name');
    if (!selectedTemplate) return toast.error('Please select a pre-approved template');
    if (!activeAccount) return toast.error('Please select a WhatsApp Business account');
    if (sendType === 'later' && !scheduledAt) return toast.error('Please specify scheduled date/time');

    if (recipientMode === 'group' && !selectedGroup) {
      return toast.error('Please select a saved contact segment');
    }

    let combinedManual = [...manualPhones];
    if (recipientMode === 'manual' && manualInput.trim()) {
      const extra = manualInput
        .split(/[\n,; ]+/)
        .map(normalizePhone)
        .filter(Boolean);
      combinedManual = Array.from(new Set([...combinedManual, ...extra]));
    }

    if (recipientMode === 'manual' && selectedContactIds.size === 0 && combinedManual.length === 0) {
      return toast.error('Select at least one contact from the list or add a manual phone number');
    }

    try {
      setIsSubmitting(true);
      const payload = {
        name: name.trim(),
        whatsappAccountId: activeAccount._id,
        template: selectedTemplate,
        templateId: selectedTemplate,
        recipientMode,
        contactGroup: recipientMode === 'group' ? selectedGroup : null,
        contactGroupId: recipientMode === 'group' ? selectedGroup : null,
        selectedContactIds: recipientMode === 'manual' ? Array.from(selectedContactIds) : [],
        manualPhones: recipientMode === 'manual' ? combinedManual : [],
        scheduledAt: sendType === 'later' ? scheduledAt : null,
      };

      await broadcastAPI.create(payload);
      toast.success(sendType === 'now' ? 'Broadcast queued successfully!' : 'Broadcast scheduled!');

      setName('');
      setSelectedTemplate('');
      setScheduledAt('');
      setSendType('now');
      if (recipientMode === 'manual') {
        setSelectedContactIds(new Set());
        setManualPhones([]);
        setManualInput('');
      }

      loadHistory();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create broadcast campaign');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getTemplatePreview = () => {
    if (!selectedTemplate) return 'Select a template above to preview its message content...';
    const tpl = templates.find((t) => t._id === selectedTemplate);
    if (!tpl) return 'Template content unavailable';
    const bodyComponent = tpl.components?.find((c) => c.type === 'BODY');
    return bodyComponent?.text || 'No body content in this template';
  };

  const getSegmentSummaryLabel = () => {
    if (recipientMode === 'all') return 'All Active Contacts';
    if (recipientMode === 'group') {
      return groups.find((g) => g._id === selectedGroup)?.name || 'Select a Segment';
    }
    return `Custom (${selectedContactIds.size} list + ${manualPhones.length} manual)`;
  };

  const getRecipientsCount = () => {
    if (recipientMode === 'all') return `${totalContacts} Contacts`;
    if (recipientMode === 'group') {
      const group = groups.find((g) => g._id === selectedGroup);
      return group ? `${group.contactCount || 0} Contacts` : '0 Contacts';
    }
    return `${manualUniqueCount} Unique Recipients`;
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'COMPLETED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 size={12} /> Completed
          </span>
        );
      case 'PROCESSING':
      case 'IN_PROGRESS':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            <Loader2 size={12} className="animate-spin" /> Processing
          </span>
        );
      case 'SCHEDULED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <Clock size={12} /> Scheduled
          </span>
        );
      case 'FAILED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
            <XCircle size={12} /> Failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20">
            {status}
          </span>
        );
    }
  };

  if (loadingData) {
    return (
      <div className="flex h-[70vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="animate-spin text-[#FF6A00] h-9 w-9" />
          <p className={`text-sm font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Loading broadcast panel...</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`space-y-6 sm:space-y-8 max-w-6xl mx-auto pb-28 px-2 sm:px-4 ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
      {/* Header section */}
      <div className={`flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-6 ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
        <div>
          <h1 className={`text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
            <Megaphone className="h-6 w-6 text-[#FF6A00]" />
            Official Broadcast Campaigns
          </h1>
          <p className={`text-xs sm:text-sm mt-1 max-w-2xl ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Send bulk WhatsApp messages to all contacts, saved segments, or hand-picked list &amp; manual phone numbers.
          </p>
        </div>
      </div>

      {/* Main Send Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
        {/* Creation Fields (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 shadow-xs ${isDark ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200'}`}>
            <h2 className={`text-xs sm:text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] text-xs font-bold">1</span>
              Configure Campaign Details
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>Campaign Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Festive Discount 2026"
                  className={`w-full rounded-xl border px-4 py-2.5 text-xs outline-none transition-all ${
                    isDark
                      ? 'border-white/10 bg-slate-950 text-white placeholder-slate-500 focus:border-[#FF6A00]'
                      : 'border-slate-200 bg-slate-50 text-slate-900 placeholder-slate-400 focus:border-[#FF6A00]'
                  }`}
                />
              </div>

              <div className="space-y-1.5">
                <label className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>WhatsApp Sender Account</label>
                <select
                  value={activeAccount?._id || ''}
                  onChange={(e) => setActiveAccount(whatsappAccounts.find((a) => a._id === e.target.value))}
                  className={`w-full rounded-xl border px-4 py-2.5 text-xs outline-none transition-all ${
                    isDark
                      ? 'border-white/10 bg-slate-950 text-white focus:border-[#FF6A00]'
                      : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-[#FF6A00]'
                  }`}
                >
                  {whatsappAccounts.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.verifiedName} ({a.displayPhoneNumber})
                    </option>
                  ))}
                  {whatsappAccounts.length === 0 && <option value="">No connected accounts found</option>}
                </select>
              </div>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 shadow-xs ${isDark ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200'}`}>
            <h2 className={`text-xs sm:text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] text-xs font-bold">2</span>
              Target Audience &amp; Template
            </h2>

            {/* Recipient Mode Selector */}
            <div className="space-y-2">
              <label className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                Select Recipient Source
              </label>
              <div className={`grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 rounded-xl border ${isDark ? 'bg-slate-950 border-white/10' : 'bg-slate-100 border-slate-200'}`}>
                <button
                  type="button"
                  onClick={() => setRecipientMode('all')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                    recipientMode === 'all'
                      ? 'bg-[#FF6A00] text-white'
                      : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users size={14} /> All Contacts ({totalContacts})
                </button>
                <button
                  type="button"
                  onClick={() => setRecipientMode('group')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                    recipientMode === 'group'
                      ? 'bg-[#FF6A00] text-white'
                      : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ListChecks size={14} /> Saved Segment ({groups.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecipientMode('manual')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                    recipientMode === 'manual'
                      ? 'bg-[#FF6A00] text-white'
                      : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Phone size={14} /> Pick List / Manual
                </button>
              </div>
            </div>

            {/* Segment Dropdown if 'group' */}
            {recipientMode === 'group' && (
              <div className="space-y-1.5">
                <label className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  Saved Contact Segment
                </label>
                <select
                  value={selectedGroup}
                  onChange={(e) => setSelectedGroup(e.target.value)}
                  className={`w-full rounded-xl border px-4 py-2.5 text-xs outline-none transition-all ${
                    isDark
                      ? 'border-white/10 bg-slate-950 text-white focus:border-[#FF6A00]'
                      : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-[#FF6A00]'
                  }`}
                >
                  {groups.length === 0 ? (
                    <option value="">No segments created yet — create one in Contacts</option>
                  ) : (
                    groups.map((g) => (
                      <option key={g._id} value={g._id}>
                        {g.name} ({g.contactCount || 0} contacts)
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {/* Direct List Selection + Manual Phone Entry if 'manual' */}
            {recipientMode === 'manual' && (
              <div className={`rounded-xl border p-4 space-y-4 ${isDark ? 'bg-slate-950/70 border-white/10' : 'bg-slate-50 border-slate-200'}`}>
                {/* Real Contact List Picker */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold">
                      1. Select From Contact List ({selectedContactIds.size} selected)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSyncWhatsApp}
                        disabled={syncingWa}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25"
                      >
                        <RefreshCw className={`w-3 h-3 ${syncingWa ? 'animate-spin' : ''}`} />
                        Sync WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={selectAllVisible}
                        className="text-[11px] font-semibold text-[#FF6A00] hover:underline"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedContactIds(new Set())}
                        className="text-[11px] font-semibold text-slate-400 hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="Filter contacts by name or phone..."
                      className={`w-full rounded-lg border pl-8 pr-3 py-2 text-xs outline-none ${
                        isDark ? 'bg-slate-900 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    />
                  </div>

                  <div className="max-h-44 overflow-y-auto rounded-lg border border-inherit divide-y divide-slate-200/10">
                    {filteredContacts.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-400">
                        No contacts found. Click &ldquo;Sync WhatsApp&rdquo; or enter manual numbers below.
                      </p>
                    ) : (
                      filteredContacts.map((c) => {
                        const checked = selectedContactIds.has(String(c._id));
                        return (
                          <button
                            key={c._id}
                            type="button"
                            onClick={() => toggleContact(c._id)}
                            className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs ${
                              checked
                                ? isDark ? 'bg-[#FF6A00]/15' : 'bg-orange-50'
                                : isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-slate-100'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#FF6A00] shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className="font-semibold truncate">{c.name || 'Unnamed'}</span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 shrink-0">{c.phone}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Manual Numbers Input */}
                <div className="space-y-2 pt-3 border-t border-inherit">
                  <label className="text-xs font-bold block">
                    2. Add Manual WhatsApp Numbers ({manualPhones.length} added)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addManualNumbers();
                        }
                      }}
                      placeholder="e.g. 919876543210, +91 98111 22334"
                      className={`flex-1 rounded-lg border px-3 py-2 text-xs font-mono outline-none ${
                        isDark ? 'bg-slate-900 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={addManualNumbers}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-bold bg-[#FF6A00] hover:bg-[#e05d00] text-white"
                    >
                      <Plus size={14} /> Add
                    </button>
                  </div>
                  {manualPhones.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {manualPhones.map((phone) => (
                        <span
                          key={phone}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono border ${
                            isDark ? 'bg-white/5 border-white/10 text-slate-200' : 'bg-white border-slate-200 text-slate-800'
                          }`}
                        >
                          +{phone}
                          <button
                            type="button"
                            onClick={() => removeManualPhone(phone)}
                            className="text-slate-400 hover:text-red-400"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Template */}
            <div className="space-y-1.5">
              <label className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>Meta Template</label>
              <select
                value={selectedTemplate}
                onChange={(e) => setSelectedTemplate(e.target.value)}
                className={`w-full rounded-xl border px-4 py-2.5 text-xs outline-none transition-all ${
                  isDark
                    ? 'border-white/10 bg-slate-950 text-white focus:border-[#FF6A00]'
                    : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-[#FF6A00]'
                }`}
              >
                <option value="">Select an approved template...</option>
                {templates.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.language})
                  </option>
                ))}
              </select>
            </div>

            {/* Template Preview */}
            <div className={`p-4 rounded-xl border ${isDark ? 'bg-white/[0.03] border-white/5' : 'bg-slate-50 border-slate-200'}`}>
              <span className={`text-[10px] font-semibold uppercase tracking-wider block mb-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Template Body Preview
              </span>
              <p className={`font-mono text-xs whitespace-pre-wrap leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                {getTemplatePreview()}
              </p>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 shadow-xs ${isDark ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200'}`}>
            <h2 className={`text-xs sm:text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] text-xs font-bold">3</span>
              Schedule Broadcast
            </h2>

            <div className={`flex gap-2 p-1 rounded-xl border w-fit ${isDark ? 'bg-slate-950 border-white/10' : 'bg-slate-100 border-slate-200'}`}>
              <button
                type="button"
                onClick={() => setSendType('now')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  sendType === 'now'
                    ? 'bg-[#FF6A00] text-white shadow-xs'
                    : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Send Instantly
              </button>
              <button
                type="button"
                onClick={() => setSendType('later')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  sendType === 'later'
                    ? 'bg-[#FF6A00] text-white shadow-xs'
                    : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Schedule Delivery
              </button>
            </div>

            {sendType === 'later' && (
              <div className="space-y-1.5 max-w-sm">
                <label className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>Target Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className={`w-full rounded-xl border px-4 py-2.5 text-xs outline-none transition-all ${
                    isDark
                      ? 'border-white/10 bg-slate-950 text-white focus:border-[#FF6A00]'
                      : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-[#FF6A00]'
                  }`}
                />
              </div>
            )}
          </div>
        </div>

        {/* Sidebar Summary (1 col) */}
        <div className="space-y-6">
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-6 lg:sticky lg:top-6 shadow-xs ${isDark ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200'}`}>
            <h2 className={`text-xs sm:text-sm font-bold uppercase tracking-wider ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Campaign Summary
            </h2>

            <div className={`space-y-3.5 border-b pb-5 ${isDark ? 'border-white/10' : 'border-slate-100'}`}>
              <div className="flex justify-between items-center gap-2 text-xs">
                <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Recipients Target</span>
                <span className={`font-bold text-right ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  {getSegmentSummaryLabel()}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Estimated Recipients</span>
                <span className={`font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  {getRecipientsCount()}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Delivery Mode</span>
                <span className={`font-bold capitalize ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  {sendType === 'now' ? 'Instant Send' : 'Delayed Schedule'}
                </span>
              </div>
            </div>

            <button
              onClick={handleSend}
              disabled={isSubmitting || !activeAccount}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#FF6A00] hover:bg-[#ff7b1a] px-4 py-3 text-xs font-bold text-white shadow-lg shadow-[#FF6A00]/20 transition disabled:opacity-50 disabled:cursor-not-allowed min-h-[44px]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Queueing...
                </>
              ) : (
                <>
                  <Send size={14} /> Send Broadcast
                </>
              )}
            </button>

            {!activeAccount && (
              <div className="flex items-center gap-2 text-[11px] text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                <AlertCircle size={16} className="shrink-0" />
                <span>Connect a WhatsApp Business account in Integrations to dispatch broadcasts.</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Broadcast History & Status section */}
      <div className={`rounded-2xl border p-4 sm:p-6 space-y-5 shadow-xs ${isDark ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200'}`}>
        <div className="flex justify-between items-center">
          <div>
            <h2 className={`text-xs sm:text-sm font-bold uppercase tracking-wider ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Broadcast History &amp; Analytics
            </h2>
            <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Real-time delivery status of scheduled and dispatched campaigns.
            </p>
          </div>
          <button
            onClick={loadHistory}
            disabled={loadingHistory}
            className={`p-2 rounded-xl border transition-colors ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
                : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
            }`}
            title="Refresh History"
            aria-label="Refresh History"
          >
            <RefreshCw size={14} className={loadingHistory ? 'animate-spin' : ''} />
          </button>
        </div>

        {/* Desktop View Table */}
        <div className="hidden md:block overflow-x-auto border border-inherit rounded-xl">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className={`font-semibold uppercase tracking-wider text-[11px] ${isDark ? 'bg-slate-950 text-slate-400 border-b border-white/10' : 'bg-slate-50 text-slate-500 border-b border-slate-200'}`}>
                <th className="p-3.5">Campaign Name</th>
                <th className="p-3.5">Target Audience</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-center">Sent / Failed</th>
                <th className="p-3.5">Date Executed</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-white/5 text-slate-300' : 'divide-slate-100 text-slate-700'}`}>
              {broadcasts.map((b) => (
                <tr key={b._id} className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}>
                  <td className={`p-3.5 font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{b.name}</td>
                  <td className="p-3.5">
                    {b.recipientMode === 'manual'
                      ? `Custom (${(b.selectedContacts?.length || 0) + (b.manualPhones?.length || 0)} selected)`
                      : b.contactGroup?.name || 'All Contacts'}
                  </td>
                  <td className="p-3.5">{getStatusBadge(b.status)}</td>
                  <td className="p-3.5 text-center font-semibold">
                    <span className="text-emerald-500">{b.sentCount || 0}</span>
                    <span className="text-slate-400 mx-1">/</span>
                    {b.failedCount > 0 ? (
                      <button
                        onClick={() => setSelectedBroadcastFailures(b._id)}
                        className="text-red-500 hover:underline"
                        title="View failure reasons"
                      >
                        {b.failedCount}
                      </button>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className={`p-3.5 font-mono text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {b.scheduledAt ? new Date(b.scheduledAt).toLocaleString() : new Date(b.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {broadcasts.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500 font-medium">
                    No broadcast campaigns dispatched yet. Use the fields above to configure your first send!
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile View Cards */}
        <div className="block md:hidden divide-y divide-inherit">
          {broadcasts.map((b) => (
            <div key={b._id} className="py-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className={`font-bold text-sm ${isDark ? 'text-white' : 'text-slate-900'}`}>{b.name}</span>
                {getStatusBadge(b.status)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Target:{' '}
                  {b.recipientMode === 'manual'
                    ? `Custom (${(b.selectedContacts?.length || 0) + (b.manualPhones?.length || 0)})`
                    : b.contactGroup?.name || 'All Contacts'}
                </span>
                <span>
                  Sent: <strong className="text-emerald-500">{b.sentCount || 0}</strong> | Failed:{' '}
                  <strong className="text-red-500">{b.failedCount || 0}</strong>
                </span>
              </div>
              <p className="text-[10px] font-mono text-slate-400">
                {b.scheduledAt ? new Date(b.scheduledAt).toLocaleString() : new Date(b.createdAt).toLocaleString()}
              </p>
            </div>
          ))}
          {broadcasts.length === 0 && (
            <p className="p-6 text-center text-xs text-slate-500">No broadcast campaigns yet.</p>
          )}
        </div>
      </div>

      {selectedBroadcastFailures && (
        <FailedMessagesModal
          broadcastId={selectedBroadcastFailures}
          onClose={() => setSelectedBroadcastFailures(null)}
          isDark={isDark}
        />
      )}
    </div>
  );
}
