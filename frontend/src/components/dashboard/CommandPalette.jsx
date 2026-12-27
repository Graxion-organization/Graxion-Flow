import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  CornerDownLeft,
  ArrowRight,
  Plus,
  PlayCircle,
  Users,
  Workflow,
  ClipboardList,
  Sun,
  Moon,
  X,
  FileText,
  MessageCircle,
  Globe,
  Loader2,
} from 'lucide-react';
import { contactAPI } from '../../services/api';
import { formBotApi } from '../../telegram/form-bot/services/formBotApi';

export default function CommandPalette({
  open,
  onClose,
  navItems,
  onNavigate,
  isDark,
  onToggleTheme,
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [forms, setForms] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [contactsQuery, setContactsQuery] = useState('');
  const [searchingRemote, setSearchingRemote] = useState(false);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const allowedPaths = useMemo(
    () => new Set((Array.isArray(navItems) ? navItems : []).map((item) => item.to)),
    [navItems]
  );
  const canSeeFormBot = allowedPaths.has('/app/telegram/form-bot');
  const canSeeCustomers = allowedPaths.has('/app/contacts');
  const canSeeBroadcast = allowedPaths.has('/app/broadcast');
  const canSeeFlows = allowedPaths.has('/app/flow-builder');
  const canSeeWebBot = allowedPaths.has('/app/web-bot');

  // Load workspace Telegram forms once each time the palette opens
  useEffect(() => {
    if (!open || !canSeeFormBot) {
      setForms([]);
      return undefined;
    }
    let cancelled = false;
    formBotApi
      .listForms({}, { skipErrorToast: true })
      .then((res) => {
        if (cancelled) return;
        const rows = res?.data?.data?.forms || res?.data?.data || [];
        setForms(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setForms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, canSeeFormBot]);

  // Debounced live search for Customers when user types >= 2 characters
  useEffect(() => {
    if (!open || !canSeeCustomers) {
      setContacts([]);
      setContactsQuery('');
      setSearchingRemote(false);
      return undefined;
    }
    const q = query.trim();
    if (q.length < 2) {
      setContacts([]);
      setContactsQuery('');
      setSearchingRemote(false);
      return undefined;
    }
    let cancelled = false;
    setContacts([]);
    setContactsQuery('');
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      contactAPI
        .getAll({ search: q, limit: 5 }, { skipErrorToast: true })
        .then((res) => {
          if (cancelled) return;
          const rows =
            res?.data?.data?.contacts ||
            res?.data?.data ||
            res?.data?.contacts ||
            [];
          setContacts(Array.isArray(rows) ? rows.slice(0, 5) : []);
          setContactsQuery(q);
        })
        .catch(() => {
          if (!cancelled) {
            setContacts([]);
            setContactsQuery(q);
          }
        })
        .finally(() => {
          if (!cancelled) setSearchingRemote(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, canSeeCustomers]);

  const quickActions = useMemo(() => {
    const actions = [];
    if (canSeeFormBot) {
      actions.push({
        id: 'action-new-form',
        label: 'New Telegram Form',
        description: 'Open Form Bot builder',
        group: 'Quick Actions',
        icon: ClipboardList,
        keywords: 'form bot telegram create survey builder tg',
        action: () => onNavigate?.('/app/telegram/form-bot?new=1'),
      });
    }
    if (canSeeBroadcast) {
      actions.push({
        id: 'action-new-broadcast',
        label: 'New Broadcast',
        description: 'Send bulk WhatsApp message',
        group: 'Quick Actions',
        icon: PlayCircle,
        keywords: 'broadcast whatsapp bulk message campaign send wa',
        action: () => onNavigate?.('/app/broadcast'),
      });
    }
    if (canSeeCustomers) {
      actions.push({
        id: 'action-add-contact',
        label: 'Add Customer',
        description: 'Go to Customers & CRM',
        group: 'Quick Actions',
        icon: Users,
        keywords: 'contact customer add crm lead phone email',
        action: () => onNavigate?.('/app/contacts'),
      });
    }
    if (canSeeFlows) {
      actions.push({
        id: 'action-create-flow',
        label: 'Create Chat Flow',
        description: 'Open visual flow builder',
        group: 'Quick Actions',
        icon: Workflow,
        keywords: 'flow builder automation bot workflow',
        action: () => onNavigate?.('/app/flow-builder'),
      });
    }
    if (canSeeWebBot) {
      actions.push({
        id: 'action-web-bot',
        label: 'Web Chat Bot Widget',
        description: 'Customize website & e-commerce bot',
        group: 'Quick Actions',
        icon: Globe,
        keywords: 'web bot widget website ecommerce embed chat',
        action: () => onNavigate?.('/app/web-bot'),
      });
    }
    if (typeof onToggleTheme === 'function') {
      actions.push({
        id: 'action-toggle-theme',
        label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        description: 'Update workspace appearance',
        group: 'Preferences',
        icon: isDark ? Sun : Moon,
        keywords: 'theme dark light mode appearance',
        action: () => onToggleTheme(),
      });
    }
    return actions;
  }, [
    canSeeFormBot,
    canSeeBroadcast,
    canSeeCustomers,
    canSeeFlows,
    canSeeWebBot,
    isDark,
    onNavigate,
    onToggleTheme,
  ]);

  const allEntries = useMemo(() => {
    const trimmedQuery = query.trim();
    const pageEntries = (Array.isArray(navItems) ? navItems : []).map((item) => ({
      id: `nav-${item.to}`,
      label: item.displayLabel || item.label,
      description: item.parentLabel ? `${item.parentLabel} · ${item.groupTitle}` : item.groupTitle,
      group: 'Pages',
      icon: item.icon || ArrowRight,
      keywords: `${item.label || ''} ${item.displayLabel || ''} ${item.parentLabel || ''} ${item.groupTitle || ''} ${item.to || ''}`,
      action: () => onNavigate?.(item.to),
    }));

    const formEntries = forms.slice(0, 12).map((form, idx) => ({
      id: `form-${form._id || form.slug || idx}`,
      label: form.title || 'Untitled Form',
      description: `${form.status === 'published' ? 'Published' : 'Draft'} · ${form.triggerCommand || '/forms'}`,
      group: 'Telegram Forms',
      icon: FileText,
      keywords: `${form.title || ''} ${form.triggerCommand || ''} ${form.slug || ''} form telegram tg`,
      action: () =>
        onNavigate?.(
          form._id
            ? `/app/telegram/form-bot?form=${encodeURIComponent(form._id)}`
            : '/app/telegram/form-bot'
        ),
    }));

    const freshContacts =
      trimmedQuery.length >= 2 && contactsQuery === trimmedQuery ? contacts : [];

    const contactEntries = freshContacts.map((contact, idx) => {
      const targetSearch = contact.phone || contact.email || contact.name || '';
      return {
        id: `contact-${contact._id || contact.id || idx}`,
        label: contact.name || contact.phone || contact.email || 'Customer',
        description: [contact.phone, contact.email].filter(Boolean).join(' · ') || 'Customer record',
        group: 'Customers',
        icon: MessageCircle,
        keywords: `${contact.name || ''} ${contact.phone || ''} ${contact.email || ''}`,
        action: () =>
          onNavigate?.(
            targetSearch
              ? `/app/contacts?search=${encodeURIComponent(targetSearch)}`
              : '/app/contacts'
          ),
      };
    });

    return [...quickActions, ...pageEntries, ...contactEntries, ...formEntries];
  }, [navItems, quickActions, forms, contacts, contactsQuery, query, onNavigate]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allEntries.filter((entry) => {
      if (entry.group === 'Customers') return true;
      const haystack = `${entry.label || ''} ${entry.description || ''} ${entry.keywords || ''}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [allEntries, query]);

  const groupedSections = useMemo(() => {
    const order = query.trim().length >= 2
      ? ['Customers', 'Pages', 'Telegram Forms', 'Quick Actions', 'Preferences']
      : ['Quick Actions', 'Pages', 'Telegram Forms', 'Customers', 'Preferences'];
    const map = new Map();
    order.forEach((g) => map.set(g, []));
    filteredEntries.forEach((entry) => {
      if (!map.has(entry.group)) map.set(entry.group, []);
      map.get(entry.group).push(entry);
    });
    return Array.from(map.entries()).filter(([, items]) => items.length > 0);
  }, [filteredEntries, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      setContacts([]);
      setContactsQuery('');
      setSearchingRemote(false);
      return undefined;
    }
    const timer = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(timer);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (activeIndex >= filteredEntries.length && filteredEntries.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, filteredEntries.length]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredEntries.length === 0 ? 0 : (prev + 1) % filteredEntries.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredEntries.length === 0
            ? 0
            : (prev - 1 + filteredEntries.length) % filteredEntries.length
        );
      } else if (e.key === 'Enter' && filteredEntries[activeIndex]) {
        e.preventDefault();
        const selected = filteredEntries[activeIndex];
        onClose?.();
        selected.action();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, filteredEntries, activeIndex, onClose]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector('[data-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, open]);

  if (!open) return null;

  let flatIndex = -1;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-4 sm:pt-[14vh] px-3 sm:px-4 pb-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search and commands"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />
      <div
        className={`relative flex flex-col w-full max-w-xl max-h-[calc(100dvh-2rem)] sm:max-h-[72vh] rounded-2xl border shadow-2xl overflow-hidden animate-fade-in ${
          isDark
            ? 'bg-[#0f172a] border-white/10 text-slate-100 shadow-black/60'
            : 'bg-white border-slate-200 text-slate-900 shadow-slate-900/15'
        }`}
      >
        <div
          className={`flex items-center gap-3 px-4 py-3.5 border-b shrink-0 ${
            isDark ? 'border-white/10' : 'border-slate-200'
          }`}
        >
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, forms, customers, or actions..."
            className={`flex-1 min-w-0 bg-transparent outline-none text-sm ${
              isDark
                ? 'text-slate-100 placeholder:text-slate-500'
                : 'text-slate-900 placeholder:text-slate-400'
            }`}
          />
          {searchingRemote && (
            <Loader2 size={15} className="text-[#FF6A00] animate-spin shrink-0" aria-label="Searching" />
          )}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className={`p-1 rounded-lg transition-colors shrink-0 ${
                isDark ? 'text-slate-400 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100'
              }`}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`text-[11px] font-medium px-1.5 py-0.5 rounded border tabular-nums shrink-0 ${
              isDark
                ? 'border-white/10 text-slate-400 hover:text-slate-200'
                : 'border-slate-200 text-slate-500 hover:text-slate-700'
            }`}
          >
            Esc
          </button>
        </div>

        <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto py-2 px-2 custom-scrollbar">
          {filteredEntries.length === 0 ? (
            <div className="py-10 text-center">
              {searchingRemote ? (
                <div className="flex items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 size={16} className="animate-spin text-[#FF6A00]" />
                  <span>Searching customers for "{query.trim()}"...</span>
                </div>
              ) : (
                <>
                  <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                    No results for "{query}"
                  </p>
                  <p className={`text-xs mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    Try searching for Inbox, Web Bot, Form Bot, Broadcast, or Settings.
                  </p>
                </>
              )}
            </div>
          ) : (
            groupedSections.map(([groupTitle, items]) => (
              <div key={groupTitle} className="mb-2 last:mb-0">
                <p
                  className={`px-3 pt-2 pb-1 text-[11px] font-semibold ${
                    isDark ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  {groupTitle}
                </p>
                {items.map((entry) => {
                  flatIndex += 1;
                  const idx = flatIndex;
                  const isActive = idx === activeIndex;
                  const Icon = entry.icon || Plus;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-active={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onClose?.();
                        entry.action();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                        isActive
                          ? isDark
                            ? 'bg-[#FF6A00]/15 text-slate-50'
                            : 'bg-[#FF6A00]/10 text-slate-900'
                          : isDark
                          ? 'text-slate-300 hover:bg-white/5'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[#FF6A00] text-white'
                              : isDark
                              ? 'bg-white/5 text-slate-400'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          <Icon size={16} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{entry.label}</p>
                          {entry.description && (
                            <p
                              className={`text-xs truncate ${
                                isDark ? 'text-slate-500' : 'text-slate-400'
                              }`}
                            >
                              {entry.description}
                            </p>
                          )}
                        </div>
                      </div>
                      {isActive && (
                        <CornerDownLeft size={14} className="text-[#FF6A00] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div
          className={`hidden sm:flex items-center justify-between px-4 py-2 border-t text-[11px] ${
            isDark
              ? 'border-white/10 text-slate-500 bg-black/20'
              : 'border-slate-100 text-slate-400 bg-slate-50/70'
          }`}
        >
          <div className="flex items-center gap-3 tabular-nums">
            <span>↑↓ Navigate</span>
            <span>·</span>
            <span>↵ Select</span>
            <span>·</span>
            <span>Esc Close</span>
          </div>
          <span>Quick Jump</span>
        </div>
      </div>
    </div>
  );
}
