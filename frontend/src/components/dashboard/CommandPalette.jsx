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
  const [searchingRemote, setSearchingRemote] = useState(false);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  // Load workspace Telegram forms once each time the palette opens
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    formBotApi
      .listForms()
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
  }, [open]);

  // Debounced live search for Customers when user types >= 2 characters
  useEffect(() => {
    if (!open) return undefined;
    const q = query.trim();
    if (q.length < 2) {
      setContacts([]);
      setSearchingRemote(false);
      return undefined;
    }
    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      contactAPI
        .getAll({ search: q, limit: 5 })
        .then((res) => {
          if (cancelled) return;
          const rows =
            res?.data?.data?.contacts ||
            res?.data?.data ||
            res?.data?.contacts ||
            [];
          setContacts(Array.isArray(rows) ? rows.slice(0, 5) : []);
        })
        .catch(() => {
          if (!cancelled) setContacts([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingRemote(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const quickActions = useMemo(
    () => [
      {
        id: 'action-new-form',
        label: 'New Telegram Form',
        description: 'Open Form Bot builder',
        group: 'Quick Actions',
        icon: ClipboardList,
        keywords: 'form bot telegram create survey builder',
        action: () => onNavigate('/app/telegram/form-bot?new=1'),
      },
      {
        id: 'action-new-broadcast',
        label: 'New Broadcast',
        description: 'Send bulk WhatsApp message',
        group: 'Quick Actions',
        icon: PlayCircle,
        keywords: 'broadcast whatsapp bulk message campaign send',
        action: () => onNavigate('/app/broadcast'),
      },
      {
        id: 'action-add-contact',
        label: 'Add Customer',
        description: 'Go to Customers & CRM',
        group: 'Quick Actions',
        icon: Users,
        keywords: 'contact customer add crm lead phone',
        action: () => onNavigate('/app/contacts'),
      },
      {
        id: 'action-create-flow',
        label: 'Create Chat Flow',
        description: 'Open visual flow builder',
        group: 'Quick Actions',
        icon: Workflow,
        keywords: 'flow builder automation bot workflow',
        action: () => onNavigate('/app/flow-builder'),
      },
      {
        id: 'action-toggle-theme',
        label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        description: 'Update workspace appearance',
        group: 'Preferences',
        icon: isDark ? Sun : Moon,
        keywords: 'theme dark light mode appearance',
        action: () => onToggleTheme(),
      },
    ],
    [isDark, onNavigate, onToggleTheme]
  );

  const allEntries = useMemo(() => {
    const pageEntries = (navItems || []).map((item) => ({
      id: `nav-${item.to}`,
      label: item.displayLabel || item.label,
      description: item.parentLabel ? `${item.parentLabel} · ${item.groupTitle}` : item.groupTitle,
      group: 'Pages',
      icon: item.icon || ArrowRight,
      keywords: `${item.label} ${item.parentLabel || ''} ${item.groupTitle || ''} ${item.to}`,
      action: () => onNavigate(item.to),
    }));

    const formEntries = forms.slice(0, 12).map((form) => ({
      id: `form-${form._id}`,
      label: form.title || 'Untitled Form',
      description: `${form.status === 'published' ? 'Published' : 'Draft'} · ${form.triggerCommand || '/forms'}`,
      group: 'Telegram Forms',
      icon: FileText,
      keywords: `${form.title || ''} ${form.triggerCommand || ''} ${form.slug || ''} form telegram`,
      action: () => onNavigate(`/app/telegram/form-bot?form=${encodeURIComponent(form._id || '')}`),
    }));

    const contactEntries = contacts.map((contact) => {
      const targetSearch = contact.phone || contact.email || contact.name || '';
      return {
        id: `contact-${contact._id || contact.id}`,
        label: contact.name || contact.phone || contact.email || 'Customer',
        description: [contact.phone, contact.email].filter(Boolean).join(' · ') || 'Customer record',
        group: 'Customers',
        icon: MessageCircle,
        keywords: `${contact.name || ''} ${contact.phone || ''} ${contact.email || ''}`,
        action: () =>
          onNavigate(
            targetSearch
              ? `/app/contacts?search=${encodeURIComponent(targetSearch)}`
              : '/app/contacts'
          ),
      };
    });

    return [...quickActions, ...pageEntries, ...contactEntries, ...formEntries];
  }, [navItems, quickActions, forms, contacts, onNavigate]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries;
    return allEntries.filter(
      (entry) =>
        entry.group === 'Customers' ||
        entry.label.toLowerCase().includes(q) ||
        (entry.description || '').toLowerCase().includes(q) ||
        (entry.keywords || '').toLowerCase().includes(q)
    );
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
      return;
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
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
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
        selected.action();
        onClose();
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
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[10vh] sm:pt-[14vh] px-3 sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search and commands"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />
      <div
        className={`relative w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
          isDark
            ? 'bg-[#0f172a] border-white/10 text-slate-100 shadow-black/60'
            : 'bg-white border-slate-200 text-slate-900 shadow-slate-900/15'
        }`}
      >
        <div
          className={`flex items-center gap-3 px-4 py-3.5 border-b ${
            isDark ? 'border-white/10' : 'border-slate-200'
          }`}
        >
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, forms, customers, or actions..."
            className={`flex-1 bg-transparent outline-none text-sm ${
              isDark
                ? 'text-slate-100 placeholder:text-slate-500'
                : 'text-slate-900 placeholder:text-slate-400'
            }`}
          />
          {searchingRemote && (
            <span className="text-[11px] text-slate-400 shrink-0">Searching...</span>
          )}
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className={`p-1 rounded-lg transition-colors ${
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

        <div ref={listRef} className="max-h-[60vh] overflow-y-auto py-2 px-2 custom-scrollbar">
          {filteredEntries.length === 0 ? (
            <div className="py-10 text-center">
              <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                No results for "{query}"
              </p>
              <p className={`text-xs mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                Try searching for Inbox, Form Bot, Broadcast, or Settings.
              </p>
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
                        entry.action();
                        onClose();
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
