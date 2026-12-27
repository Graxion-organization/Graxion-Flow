import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCrmStore } from '../store/crmStore';
import { PlusIcon, ArrowUpTrayIcon, UserGroupIcon } from '@heroicons/react/24/outline';
import ImportModal from '../components/contacts/ImportModal';
import GroupManager from '../components/contacts/GroupManager';
import AddContactModal from '../components/contacts/AddContactModal';
import {
  Phone,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Search,
  CheckSquare,
  Square,
  FolderPlus,
} from 'lucide-react';
import toast from 'react-hot-toast';

export default function ContactsPage() {
  const {
    contacts,
    totalContacts,
    activeGroupManualPhones,
    groups,
    fetchContacts,
    fetchGroups,
    syncWhatsAppContacts,
    isLoading,
    isSyncingWhatsApp,
  } = useCrmStore();

  const [isImportOpen, setImportOpen] = useState(false);
  const [isGroupsOpen, setGroupsOpen] = useState(false);
  const [groupModalCreateMode, setGroupModalCreateMode] = useState(false);
  const [isAddOpen, setAddOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [activeSegmentId, setActiveSegmentId] = useState('all');
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [isDark, setIsDark] = useState((localStorage.getItem('app-theme') || 'dark') === 'dark');

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) {
      setSearch(q);
    }
  }, [searchParams]);

  const refreshAll = async (segmentId = activeSegmentId, searchTerm = search) => {
    await Promise.all([
      fetchGroups(),
      fetchContacts({
        groupId: segmentId !== 'all' ? segmentId : undefined,
        search: searchTerm.trim() || undefined,
      }),
    ]);
  };

  useEffect(() => {
    fetchGroups();
  }, [fetchGroups]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchContacts({
        groupId: activeSegmentId !== 'all' ? activeSegmentId : undefined,
        search: search.trim() || undefined,
      });
    }, 180);
    return () => clearTimeout(timer);
  }, [activeSegmentId, search, fetchContacts]);

  useEffect(() => {
    const sync = () => setIsDark((localStorage.getItem('app-theme') || 'dark') === 'dark');
    window.addEventListener('app-theme-change', sync);
    return () => window.removeEventListener('app-theme-change', sync);
  }, []);

  const handleSyncWhatsApp = async () => {
    try {
      const res = await syncWhatsAppContacts();
      toast.success(res?.message || 'WhatsApp contacts synced');
      await refreshAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to sync WhatsApp contacts');
    }
  };

  const toggleSelect = (id) => {
    const key = String(id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allVisibleSelected = useMemo(
    () => contacts.length > 0 && contacts.every((c) => selectedIds.has(String(c._id))),
    [contacts, selectedIds]
  );

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(contacts.map((c) => String(c._id))));
    }
  };

  const openSegmentModal = (createFromSelection = false) => {
    setGroupModalCreateMode(createFromSelection);
    setGroupsOpen(true);
  };

  const displayTotalCount = totalContacts ?? contacts.length;

  return (
    <div className={`p-3 sm:p-6 max-w-7xl mx-auto pb-28 ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
      {/* Header with Responsive Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className={`text-2xl sm:text-3xl font-extrabold tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
            Customers &amp; Audience
          </h1>
          <p className={`mt-1 text-xs sm:text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Sync WhatsApp chats, select contacts into segments, or add manual numbers for broadcasts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleSyncWhatsApp}
            disabled={isSyncingWhatsApp}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-colors ${
              isDark
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400 hover:bg-emerald-500/20'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingWhatsApp ? 'animate-spin' : ''}`} />
            {isSyncingWhatsApp ? 'Syncing...' : 'Sync WhatsApp'}
          </button>

          <button
            type="button"
            onClick={() => openSegmentModal(false)}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-colors ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-xs'
            }`}
          >
            <UserGroupIcon className="w-4 h-4 sm:w-5 sm:h-5 text-blue-500" /> Segments ({groups.length})
          </button>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-colors ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-xs'
            }`}
          >
            <ArrowUpTrayIcon className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-500" /> Import CSV
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FF6A00] hover:bg-[#e05d00] text-white rounded-xl text-xs sm:text-sm font-bold transition-all shadow-md shadow-[#FF6A00]/25"
          >
            <PlusIcon className="w-4 h-4 sm:w-5 sm:h-5" /> Add Contact
          </button>
        </div>
      </div>

      {/* Segment Filter Tabs + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setActiveSegmentId('all');
              setSelectedIds(new Set());
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors ${
              activeSegmentId === 'all'
                ? 'bg-[#FF6A00] text-white border-[#FF6A00]'
                : isDark
                  ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            All Customers ({displayTotalCount})
          </button>
          {groups.map((g) => (
            <button
              key={g._id}
              type="button"
              onClick={() => {
                setActiveSegmentId(g._id);
                setSelectedIds(new Set());
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors ${
                activeSegmentId === g._id
                  ? 'bg-[#FF6A00] text-white border-[#FF6A00]'
                  : isDark
                    ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {g.name} ({g.contactCount ?? 0})
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, email, or tag..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none transition-colors ${
              isDark
                ? 'bg-slate-900/70 border-white/10 text-white placeholder-slate-500 focus:border-[#FF6A00]'
                : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400 focus:border-[#FF6A00]'
            }`}
          />
        </div>
      </div>

      {/* Bulk Selection Action Bar */}
      {selectedIds.size > 0 && (
        <div
          className={`mb-4 px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
            isDark
              ? 'bg-[#FF6A00]/10 border-[#FF6A00]/30 text-slate-100'
              : 'bg-orange-50 border-orange-200 text-slate-900'
          }`}
        >
          <span className="text-xs font-bold">
            {selectedIds.size} {selectedIds.size === 1 ? 'contact' : 'contacts'} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openSegmentModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#FF6A00] hover:bg-[#e05d00] text-white transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Save Selected as Segment
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                isDark ? 'border-white/15 text-slate-300 hover:bg-white/5' : 'border-slate-300 text-slate-700 hover:bg-white'
              }`}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div
        className={`rounded-2xl border shadow-xs overflow-hidden ${
          isDark ? 'bg-slate-900/60 border-white/10' : 'bg-white border-slate-200'
        }`}
      >
        {isLoading ? (
          <div className="p-12 text-center text-xs text-slate-500">Loading audience contacts...</div>
        ) : contacts.length === 0 && activeGroupManualPhones.length === 0 ? (
          <div className="p-10 sm:p-14 text-center">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3 ${
                isDark ? 'bg-white/5 text-slate-500' : 'bg-slate-100 text-slate-400'
              }`}
            >
              <UserGroupIcon className="w-7 h-7" />
            </div>
            <h3 className={`text-base font-bold mb-1 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {activeSegmentId === 'all' ? 'No contacts yet' : 'No contacts in this segment'}
            </h3>
            <p className={`text-xs max-w-sm mx-auto mb-5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {activeSegmentId === 'all'
                ? 'Sync your existing WhatsApp conversations, import a CSV, or add numbers manually.'
                : 'Open Segments to select contacts from your list or add manual phone numbers.'}
            </p>
            <div className="flex flex-wrap gap-2.5 justify-center">
              <button
                type="button"
                onClick={handleSyncWhatsApp}
                disabled={isSyncingWhatsApp}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                {isSyncingWhatsApp ? 'Syncing WhatsApp...' : 'Sync WhatsApp Chats'}
              </button>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="bg-[#FF6A00] hover:bg-[#e05d00] text-white px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md shadow-[#FF6A00]/20"
              >
                Add Contact
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            {contacts.length > 0 && (
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead
                    className={`uppercase text-[11px] font-semibold tracking-wider ${
                      isDark ? 'bg-slate-950 text-slate-400 border-b border-white/10' : 'bg-slate-50 text-slate-500 border-b border-slate-200'
                    }`}
                  >
                    <tr>
                      <th className="px-4 py-3.5 w-10">
                        <button
                          type="button"
                          onClick={toggleSelectAllVisible}
                          aria-label="Select all contacts"
                          className="text-slate-400 hover:text-[#FF6A00]"
                        >
                          {allVisibleSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#FF6A00]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </th>
                      <th className="px-4 py-3.5">Customer Name</th>
                      <th className="px-4 py-3.5">Phone Number</th>
                      <th className="px-4 py-3.5">Source</th>
                      <th className="px-4 py-3.5">Subscription Status</th>
                      <th className="px-4 py-3.5">Audience Tags</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isDark ? 'divide-white/5' : 'divide-slate-100'}`}>
                    {contacts.map((contact) => {
                      const checked = selectedIds.has(String(contact._id));
                      return (
                        <tr
                          key={contact._id}
                          className={
                            checked
                              ? isDark
                                ? 'bg-[#FF6A00]/10'
                                : 'bg-orange-50/70'
                              : isDark
                                ? 'hover:bg-white/[0.02] transition'
                                : 'hover:bg-slate-50 transition'
                          }
                        >
                          <td className="px-4 py-4">
                            <button
                              type="button"
                              onClick={() => toggleSelect(contact._id)}
                              aria-label={`Select ${contact.name || contact.phone}`}
                              className="text-slate-400 hover:text-[#FF6A00]"
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#FF6A00]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className={`px-4 py-4 font-semibold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                            {contact.name || 'Anonymous User'}
                          </td>
                          <td className={`px-4 py-4 font-mono ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                            {contact.phone}
                          </td>
                          <td className="px-4 py-4">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] uppercase font-semibold ${
                                contact.source === 'whatsapp'
                                  ? 'bg-emerald-500/15 text-emerald-500'
                                  : isDark
                                    ? 'bg-white/5 text-slate-400'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {contact.source || 'manual'}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                contact.optIn !== false
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                  : 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                              }`}
                            >
                              {contact.optIn !== false ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                              {contact.optIn !== false ? 'Subscribed' : 'Opted Out'}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            <div className="flex flex-wrap gap-1">
                              {contact.tags && contact.tags.length > 0 ? (
                                contact.tags.map((t) => (
                                  <span
                                    key={t}
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                                      isDark ? 'bg-white/5 border-white/10 text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-600'
                                    }`}
                                  >
                                    {t}
                                  </span>
                                ))
                              ) : (
                                <span className="text-slate-400 text-[11px]">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Mobile Cards */}
            {contacts.length > 0 && (
              <div className="block md:hidden divide-y divide-inherit">
                {contacts.map((contact) => {
                  const checked = selectedIds.has(String(contact._id));
                  return (
                    <div
                      key={contact._id}
                      onClick={() => toggleSelect(contact._id)}
                      className={`p-3.5 space-y-2 cursor-pointer ${
                        checked ? (isDark ? 'bg-[#FF6A00]/10' : 'bg-orange-50/70') : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#FF6A00] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className={`font-bold text-sm truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {contact.name || 'Anonymous User'}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            contact.optIn !== false
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                              : 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                          }`}
                        >
                          {contact.optIn !== false ? 'Subscribed' : 'Opted Out'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-500 font-mono pl-6">
                        <span className="inline-flex items-center gap-1.5">
                          <Phone size={12} className="text-[#FF6A00]" />
                          {contact.phone}
                        </span>
                        <span className="text-[10px] uppercase font-sans font-semibold text-emerald-500">
                          {contact.source || 'manual'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Segment Manual-Only Numbers Section */}
            {activeSegmentId !== 'all' && activeGroupManualPhones.length > 0 && (
              <div className={`p-4 border-t ${isDark ? 'border-white/10 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
                <p className={`text-xs font-bold mb-2 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  Manual Numbers in This Segment ({activeGroupManualPhones.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeGroupManualPhones.map((phone) => (
                    <span
                      key={phone}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono border ${
                        isDark ? 'bg-white/5 border-white/10 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <Phone className="w-3 h-3 text-[#FF6A00]" />
                      +{phone}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {isImportOpen && (
        <ImportModal
          onClose={() => {
            setImportOpen(false);
            refreshAll();
          }}
        />
      )}
      {isGroupsOpen && (
        <GroupManager
          onClose={() => {
            setGroupsOpen(false);
            setGroupModalCreateMode(false);
          }}
          onChanged={() => {
            setSelectedIds(new Set());
            refreshAll();
          }}
          onSelectSegment={(id) => {
            setActiveSegmentId(id);
            setSelectedIds(new Set());
          }}
          activeSegmentId={activeSegmentId}
          initialSelectedContactIds={groupModalCreateMode ? Array.from(selectedIds) : []}
          startInCreateMode={groupModalCreateMode}
          isDark={isDark}
        />
      )}
      {isAddOpen && (
        <AddContactModal
          onClose={() => {
            setAddOpen(false);
            refreshAll();
          }}
        />
      )}
    </div>
  );
}
