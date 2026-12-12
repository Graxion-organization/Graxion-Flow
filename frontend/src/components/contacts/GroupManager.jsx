import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Users,
  Plus,
  Trash2,
  Pencil,
  Search,
  Check,
  Phone,
  RefreshCw,
  Loader2,
  CheckSquare,
  Square,
  ListChecks,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { contactAPI, contactGroupAPI } from '../../services/api';

const normalizePhone = (raw) => {
  const digits = String(raw || '').trim().replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
};

export default function GroupManager({
  onClose,
  onChanged,
  onSelectSegment,
  activeSegmentId = 'all',
  initialSelectedContactIds = [],
  startInCreateMode = false,
  isDark = true,
}) {
  const [groups, setGroups] = useState([]);
  const [allContacts, setAllContacts] = useState([]);
  const [totalContacts, setTotalContacts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncingWa, setSyncingWa] = useState(false);

  // Create / Edit editor state
  const [editorMode, setEditorMode] = useState(startInCreateMode || initialSelectedContactIds.length > 0 ? 'create' : 'list'); // 'list' | 'create' | 'edit'
  const [editingId, setEditingId] = useState(null);
  const [segmentName, setSegmentName] = useState('');
  const [pickerTab, setPickerTab] = useState('list'); // 'list' | 'manual'
  const [contactSearch, setContactSearch] = useState('');
  const [selectedContactIds, setSelectedContactIds] = useState(
    () => new Set(initialSelectedContactIds.map(String))
  );
  const [manualInput, setManualInput] = useState('');
  const [manualPhones, setManualPhones] = useState([]);
  const [saveManualToContacts, setSaveManualToContacts] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const loadAll = async () => {
    try {
      setLoading(true);
      const [grpRes, contactsRes] = await Promise.all([
        contactGroupAPI.getAll(),
        contactAPI.getAll({ limit: 500 }),
      ]);
      const grpData = grpRes.data?.data || {};
      const contactsData = contactsRes.data?.data || {};
      setGroups(grpData.groups || []);
      setAllContacts(contactsData.contacts || []);
      setTotalContacts(grpData.totalContacts ?? contactsData.total ?? (contactsData.contacts || []).length);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load contact segments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSyncWhatsApp = async () => {
    try {
      setSyncingWa(true);
      const { data } = await contactAPI.syncWhatsApp();
      toast.success(data?.message || 'WhatsApp contacts synced');
      await loadAll();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to sync WhatsApp contacts');
    } finally {
      setSyncingWa(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return allContacts;
    return allContacts.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (Array.isArray(c.tags) && c.tags.some((t) => String(t).toLowerCase().includes(q)))
    );
  }, [allContacts, contactSearch]);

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

  const clearSelectedContacts = () => {
    setSelectedContactIds(new Set());
  };

  const addManualNumbers = () => {
    const rawParts = manualInput.split(/[\n,; ]+/).map((s) => s.trim()).filter(Boolean);
    if (rawParts.length === 0) return;

    const valid = [];
    let invalidCount = 0;
    for (const part of rawParts) {
      const norm = normalizePhone(part);
      if (norm) valid.push(norm);
      else invalidCount++;
    }

    if (valid.length > 0) {
      setManualPhones((prev) => Array.from(new Set([...prev, ...valid])));
      setManualInput('');
    }
    if (invalidCount > 0) {
      toast.error(`${invalidCount} invalid number(s) skipped. Include country code (7–15 digits).`);
    }
  };

  const removeManualPhone = (phone) => {
    setManualPhones((prev) => prev.filter((p) => p !== phone));
  };

  const openCreate = () => {
    setEditingId(null);
    setSegmentName('');
    setSelectedContactIds(new Set());
    setManualPhones([]);
    setManualInput('');
    setPickerTab('list');
    setEditorMode('create');
  };

  const openEdit = (group) => {
    setEditingId(group._id);
    setSegmentName(group.name || '');
    const linkedIds = (group.contacts || []).map((c) => String(typeof c === 'object' ? c._id : c));
    setSelectedContactIds(new Set(linkedIds));
    setManualPhones(Array.isArray(group.manualPhones) ? group.manualPhones : []);
    setManualInput('');
    setPickerTab('list');
    setEditorMode('edit');
  };

  const handleSaveSegment = async (e) => {
    e.preventDefault();
    const trimmedName = segmentName.trim();
    if (!trimmedName) {
      toast.error('Please enter a segment name');
      return;
    }

    // Include any un-submitted numbers currently typed in the manual box
    let combinedManual = [...manualPhones];
    if (manualInput.trim()) {
      const extra = manualInput
        .split(/[\n,; ]+/)
        .map(normalizePhone)
        .filter(Boolean);
      combinedManual = Array.from(new Set([...combinedManual, ...extra]));
    }

    const contactIds = Array.from(selectedContactIds);

    try {
      setSaving(true);
      const payload = {
        name: trimmedName,
        contactIds,
        manualPhones: combinedManual,
        saveManualToContacts,
      };

      if (editorMode === 'edit' && editingId) {
        await contactGroupAPI.update(editingId, payload);
        toast.success(`Updated segment "${trimmedName}"`);
      } else {
        await contactGroupAPI.create(payload);
        toast.success(`Created segment "${trimmedName}"`);
      }

      setEditorMode('list');
      setEditingId(null);
      setSegmentName('');
      setSelectedContactIds(new Set());
      setManualPhones([]);
      setManualInput('');
      await loadAll();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save segment');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = async (group) => {
    try {
      setDeletingId(group._id);
      await contactGroupAPI.delete(group._id);
      toast.success(`Deleted segment "${group.name}"`);
      if (activeSegmentId === group._id && onSelectSegment) {
        onSelectSegment('all');
      }
      await loadAll();
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete segment');
    } finally {
      setDeletingId(null);
    }
  };

  const totalUniquePreviewCount = useMemo(() => {
    const phones = new Set();
    allContacts.forEach((c) => {
      if (selectedContactIds.has(String(c._id))) {
        const norm = normalizePhone(c.phone);
        if (norm) phones.add(norm);
      }
    });
    manualPhones.forEach((p) => phones.add(p));
    return Math.max(phones.size, selectedContactIds.size);
  }, [allContacts, selectedContactIds, manualPhones]);

  const modalBg = isDark
    ? 'bg-slate-900 border-white/10 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const subSurface = isDark
    ? 'bg-slate-950/70 border-white/10'
    : 'bg-slate-50 border-slate-200';
  const inputCls = isDark
    ? 'bg-slate-950 border-white/10 text-white placeholder-slate-500 focus:border-[#FF6A00]'
    : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400 focus:border-[#FF6A00]';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`border rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] ${modalBg}`}
      >
        {/* Header */}
        <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FF6A00]/15 text-[#FF6A00] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold truncate">
                {editorMode === 'create'
                  ? 'Create Contact Segment'
                  : editorMode === 'edit'
                    ? 'Edit Contact Segment'
                    : 'Contact Segments'}
              </h2>
              <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Real WhatsApp &amp; CRM contacts · Select from list or add manual numbers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`p-1.5 rounded-lg transition-colors ${isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#FF6A00]" />
              Loading real contacts &amp; segments...
            </div>
          ) : editorMode === 'list' ? (
            <>
              {/* Top Utility Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleSyncWhatsApp}
                  disabled={syncingWa}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    isDark
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingWa ? 'animate-spin' : ''}`} />
                  {syncingWa ? 'Syncing WhatsApp...' : 'Sync WhatsApp Chats'}
                </button>

                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FF6A00] hover:bg-[#e05d00] text-white transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  New Segment
                </button>
              </div>

              {/* Segment Rows */}
              <div className="space-y-2.5">
                {/* All Contacts (Live Count) */}
                <div
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                    activeSegmentId === 'all'
                      ? 'border-[#FF6A00]/60 bg-[#FF6A00]/10'
                      : subSurface
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectSegment) onSelectSegment('all');
                      onClose();
                    }}
                    className="flex-1 text-left min-w-0"
                  >
                    <p className="text-sm font-bold truncate">All Customers</p>
                    <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      All synced WhatsApp &amp; saved CRM contacts
                    </p>
                  </button>
                  <span className={`text-xs font-mono font-semibold px-2.5 py-1 rounded-lg shrink-0 ${
                    isDark ? 'bg-white/10 text-slate-200' : 'bg-slate-200 text-slate-800'
                  }`}>
                    {totalContacts} {totalContacts === 1 ? 'contact' : 'contacts'}
                  </span>
                </div>

                {/* Real Saved Segments */}
                {groups.length === 0 ? (
                  <div className={`p-6 rounded-xl border text-center space-y-2 ${subSurface}`}>
                    <p className="text-sm font-semibold">No custom segments created yet</p>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Click &ldquo;New Segment&rdquo; to select contacts from your real list or add manual WhatsApp numbers.
                    </p>
                  </div>
                ) : (
                  groups.map((group) => {
                    const isSelected = activeSegmentId === group._id;
                    const linkedLen = Array.isArray(group.contacts) ? group.contacts.length : 0;
                    const manualLen = Array.isArray(group.manualPhones) ? group.manualPhones.length : 0;
                    const count = group.contactCount ?? linkedLen + manualLen;

                    return (
                      <div
                        key={group._id}
                        className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                          isSelected ? 'border-[#FF6A00]/60 bg-[#FF6A00]/10' : subSurface
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (onSelectSegment) onSelectSegment(group._id);
                            onClose();
                          }}
                          className="flex-1 text-left min-w-0"
                        >
                          <p className="text-sm font-bold truncate">{group.name}</p>
                          <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {linkedLen} from list{manualLen > 0 ? ` · ${manualLen} manual` : ''}
                          </p>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`text-xs font-mono font-semibold px-2.5 py-1 rounded-lg ${
                            isDark ? 'bg-white/10 text-slate-200' : 'bg-slate-200 text-slate-800'
                          }`}>
                            {count} {count === 1 ? 'contact' : 'contacts'}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEdit(group)}
                            title="Edit segment members"
                            className={`p-1.5 rounded-lg transition-colors ${
                              isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
                            }`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroup(group)}
                            disabled={deletingId === group._id}
                            title="Delete segment"
                            className="p-1.5 rounded-lg text-red-400 hover:text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                          >
                            {deletingId === group._id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <form onSubmit={handleSaveSegment} className="space-y-4">
              {/* Segment Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Segment Name</label>
                <input
                  type="text"
                  value={segmentName}
                  onChange={(e) => setSegmentName(e.target.value)}
                  placeholder="e.g. VIP Buyers, Pune Leads, Repeat Customers"
                  maxLength={100}
                  required
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors ${inputCls}`}
                />
              </div>

              {/* Mode Switcher: Contact List vs Manual Numbers */}
              <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${subSurface}`}>
                <button
                  type="button"
                  onClick={() => setPickerTab('list')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    pickerTab === 'list'
                      ? 'bg-[#FF6A00] text-white'
                      : isDark
                        ? 'text-slate-400 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ListChecks className="w-4 h-4" />
                  Select From List ({selectedContactIds.size})
                </button>
                <button
                  type="button"
                  onClick={() => setPickerTab('manual')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    pickerTab === 'manual'
                      ? 'bg-[#FF6A00] text-white'
                      : isDark
                        ? 'text-slate-400 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Phone className="w-4 h-4" />
                  Manual Numbers ({manualPhones.length})
                </button>
              </div>

              {/* Tab 1: Select From Real Contact List */}
              {pickerTab === 'list' ? (
                <div className={`rounded-xl border p-3.5 space-y-3 ${subSurface}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={contactSearch}
                        onChange={(e) => setContactSearch(e.target.value)}
                        placeholder="Search by name, phone, or tag..."
                        className={`w-full rounded-lg border pl-9 pr-3 py-2 text-xs outline-none ${inputCls}`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSyncWhatsApp}
                      disabled={syncingWa}
                      className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                        isDark
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingWa ? 'animate-spin' : ''}`} />
                      Sync WhatsApp
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                      Showing {filteredContacts.length} of {allContacts.length} contacts
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={selectAllVisible}
                        className="font-semibold text-[#FF6A00] hover:underline"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={clearSelectedContacts}
                        className={`font-semibold hover:underline ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/10 rounded-lg border border-inherit">
                    {filteredContacts.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                        <p>No contacts found.</p>
                        <p>Click &ldquo;Sync WhatsApp&rdquo; above or switch to &ldquo;Manual Numbers&rdquo; to enter numbers directly.</p>
                      </div>
                    ) : (
                      filteredContacts.map((contact) => {
                        const checked = selectedContactIds.has(String(contact._id));
                        return (
                          <button
                            key={contact._id}
                            type="button"
                            onClick={() => toggleContact(contact._id)}
                            className={`w-full px-3 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                              checked
                                ? isDark
                                  ? 'bg-[#FF6A00]/15'
                                  : 'bg-orange-50'
                                : isDark
                                  ? 'hover:bg-white/[0.03]'
                                  : 'hover:bg-slate-100'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#FF6A00] shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">
                                  {contact.name || 'Unnamed Contact'}
                                </p>
                                <p className={`text-[11px] font-mono truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                  {contact.phone}
                                </p>
                              </div>
                            </div>
                            {contact.source && (
                              <span className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded shrink-0 ${
                                contact.source === 'whatsapp'
                                  ? 'bg-emerald-500/15 text-emerald-500'
                                  : isDark
                                    ? 'bg-white/10 text-slate-400'
                                    : 'bg-slate-200 text-slate-600'
                              }`}>
                                {contact.source}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                /* Tab 2: Manual Phone Number Entry */
                <div className={`rounded-xl border p-3.5 space-y-3 ${subSurface}`}>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold">
                      Enter WhatsApp numbers (with country code, comma or newline separated)
                    </label>
                    <textarea
                      rows={3}
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder={'919876543210\n+91 98111 22334, 919820012345'}
                      className={`w-full rounded-lg border p-3 text-xs font-mono outline-none ${inputCls}`}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveManualToContacts}
                          onChange={(e) => setSaveManualToContacts(e.target.checked)}
                          className="rounded accent-[#FF6A00]"
                        />
                        <span className={isDark ? 'text-slate-300' : 'text-slate-700'}>
                          Also save manual numbers to Contacts
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={addManualNumbers}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 transition-opacity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Numbers
                      </button>
                    </div>
                  </div>

                  {manualPhones.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-inherit">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold">
                          Added Manual Numbers ({manualPhones.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setManualPhones([])}
                          className="text-red-400 hover:underline"
                        >
                          Clear all
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                        {manualPhones.map((phone) => (
                          <span
                            key={phone}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono border ${
                              isDark
                                ? 'bg-white/5 border-white/10 text-slate-200'
                                : 'bg-white border-slate-200 text-slate-800'
                            }`}
                          >
                            +{phone}
                            <button
                              type="button"
                              onClick={() => removeManualPhone(phone)}
                              aria-label={`Remove ${phone}`}
                              className="text-slate-400 hover:text-red-400"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Footer Actions */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <p className={`text-xs font-mono ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Total unique recipients: <strong className="text-[#FF6A00]">{totalUniquePreviewCount}</strong>
                </p>
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setEditorMode('list');
                      setEditingId(null);
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      isDark
                        ? 'border-white/10 text-slate-300 hover:bg-white/5'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-[#FF6A00] hover:bg-[#e05d00] text-white transition-colors disabled:opacity-50"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {editorMode === 'edit' ? 'Save Changes' : 'Create Segment'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
