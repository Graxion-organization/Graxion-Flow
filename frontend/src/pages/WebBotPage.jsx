import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Globe,
  Plus,
  Copy,
  Check,
  Upload,
  Trash2,
  RefreshCw,
  MessageSquare,
  X,
  Send,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  Save,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { webWidgetAPI, agentAPI } from '../services/api';
import { confirmAction } from '../components/common/ConfirmDialog';

const DEFAULT_FORM = {
  name: '',
  botName: 'Store Assistant',
  welcomeMessage: 'Hi! Looking for a product or help with an order? Ask me anything.',
  placeholder: 'Type your message...',
  iconUrl: '',
  brandColor: '#FF6A00',
  position: 'bottom-right',
  buttonSize: 'md',
  customButtonSize: 56,
  panelWidth: 360,
  panelHeight: 520,
  offsetX: 20,
  offsetY: 20,
  showPoweredBy: true,
  quickPromptsText: 'Track my order\nShow best sellers\nShipping & returns',
  allowedDomainsText: '',
  agent: '',
  isActive: true,
};

const SIZE_PRESETS = [
  { label: 'Compact', width: 320, height: 440 },
  { label: 'Standard', width: 360, height: 520 },
  { label: 'Large', width: 420, height: 620 },
];

const POSITION_LABELS = {
  'bottom-right': 'Bottom Right',
  'bottom-left': 'Bottom Left',
  'top-right': 'Top Right',
  'top-left': 'Top Left',
};

const clampNum = (raw, min, max, fallback) => {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
};

const COLOR_PRESETS = ['#FF6A00', '#0F172A', '#2563EB', '#059669', '#DC2626', '#7C3AED'];

const resolveEmbedOrigin = () => {
  const apiUrl = process.env.REACT_APP_API_URL;
  if (apiUrl) {
    try {
      return new URL(apiUrl).origin;
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined' && window.location.hostname.includes('graxion.in')) {
    return 'https://apiflow.graxion.in';
  }
  return typeof window !== 'undefined' ? window.location.origin : 'https://apiflow.graxion.in';
};

const isSafePreviewUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export default function WebBotPage() {
  const [widgets, setWidgets] = useState([]);
  const [agents, setAgents] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [isCreating, setIsCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const fileInputRef = useRef(null);

  const selectedWidget = useMemo(
    () => widgets.find((w) => w._id === selectedId) || null,
    [widgets, selectedId]
  );

  const hydrateForm = (w) => {
    setForm({
      name: w.name || '',
      botName: w.botName || 'Store Assistant',
      welcomeMessage: w.welcomeMessage || '',
      placeholder: w.placeholder || 'Type your message...',
      iconUrl: w.iconUrl || '',
      brandColor: w.brandColor || '#FF6A00',
      position: w.position || 'bottom-right',
      buttonSize: w.buttonSize || 'md',
      customButtonSize: clampNum(w.customButtonSize, 36, 96, 56),
      panelWidth: clampNum(w.panelWidth, 280, 520, 360),
      panelHeight: clampNum(w.panelHeight, 340, 760, 520),
      offsetX: clampNum(w.offsetX, 0, 200, 20),
      offsetY: clampNum(w.offsetY, 0, 200, 20),
      showPoweredBy: w.showPoweredBy !== false,
      quickPromptsText: Array.isArray(w.quickPrompts) ? w.quickPrompts.join('\n') : '',
      allowedDomainsText: Array.isArray(w.allowedDomains) ? w.allowedDomains.join('\n') : '',
      agent: w.agent?._id || w.agent || '',
      isActive: w.isActive !== false,
    });
  };

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      try {
        const [widgetRes, agentRes] = await Promise.all([
          webWidgetAPI.getAll(),
          agentAPI.getAll(),
        ]);
        if (!active) return;
        const list = widgetRes.data?.data?.widgets || [];
        const agentList = agentRes.data?.data?.agents || [];
        setWidgets(list);
        setAgents(agentList);
        if (list.length > 0) {
          setSelectedId(list[0]._id);
          hydrateForm(list[0]);
          setIsCreating(false);
        } else {
          setIsCreating(true);
          setForm({
            ...DEFAULT_FORM,
            name: 'My Store Bot',
            agent: agentList[0]?._id || '',
          });
        }
      } catch (err) {
        if (active) {
          toast.error(err.response?.data?.message || 'Could not load web bots.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadData();
    return () => {
      active = false;
    };
  }, []);

  const handleSelectWidget = (w) => {
    setSelectedId(w._id);
    setIsCreating(false);
    hydrateForm(w);
  };

  const handleStartCreate = () => {
    setSelectedId(null);
    setIsCreating(true);
    setForm({
      ...DEFAULT_FORM,
      name: '',
      agent: agents[0]?._id || '',
    });
  };

  const buildPayload = () => ({
    name: form.name.trim(),
    botName: form.botName.trim() || 'Store Assistant',
    welcomeMessage: form.welcomeMessage.trim(),
    placeholder: form.placeholder.trim() || 'Type your message...',
    iconUrl: form.iconUrl.trim(),
    brandColor: /^#[0-9a-fA-F]{6}$/.test(form.brandColor) ? form.brandColor : '#FF6A00',
    position: form.position,
    buttonSize: form.buttonSize,
    customButtonSize: clampNum(form.customButtonSize, 36, 96, 56),
    panelWidth: clampNum(form.panelWidth, 280, 520, 360),
    panelHeight: clampNum(form.panelHeight, 340, 760, 520),
    offsetX: clampNum(form.offsetX, 0, 200, 20),
    offsetY: clampNum(form.offsetY, 0, 200, 20),
    showPoweredBy: Boolean(form.showPoweredBy),
    quickPrompts: form.quickPromptsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5),
    allowedDomains: form.allowedDomainsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    agent: form.agent || null,
    isActive: Boolean(form.isActive),
  });

  const handleSave = async (e) => {
    e.preventDefault();
    if (form.name.trim().length < 2) {
      toast.error('Please enter a widget name (at least 2 characters).');
      return;
    }
    if (form.iconUrl.trim() && !isSafePreviewUrl(form.iconUrl)) {
      toast.error('Icon URL must start with https:// or http://');
      return;
    }

    setSaving(true);
    try {
      const payload = buildPayload();
      if (isCreating || !selectedWidget) {
        const res = await webWidgetAPI.create(payload);
        const created = res.data?.data?.widget;
        if (created) {
          setWidgets((prev) => [created, ...prev]);
          setSelectedId(created._id);
          setIsCreating(false);
          hydrateForm(created);
        }
        toast.success('Web Bot created! Copy the embed code onto your store.');
      } else {
        const res = await webWidgetAPI.update(selectedWidget._id, payload);
        const updated = res.data?.data?.widget;
        if (updated) {
          setWidgets((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
          hydrateForm(updated);
        }
        toast.success('Web Bot updated.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save Web Bot.');
    } finally {
      setSaving(false);
    }
  };

  const handleIconUpload = async (e) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;

    if (!selectedWidget) {
      toast.error('Save the bot first, then upload your custom icon.');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(file.type)) {
      toast.error('Only PNG, JPG, WebP, or GIF images are allowed.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Icon must be 2 MB or smaller.');
      return;
    }

    setUploadingIcon(true);
    try {
      const res = await webWidgetAPI.uploadIcon(selectedWidget._id, file);
      const url = res.data?.data?.iconUrl;
      if (url) {
        setForm((prev) => ({ ...prev, iconUrl: url }));
        setWidgets((prev) =>
          prev.map((w) => (w._id === selectedWidget._id ? { ...w, iconUrl: url } : w))
        );
        toast.success('Custom icon uploaded.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Icon upload failed. You can paste an HTTPS icon URL instead.');
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleRotateKey = async () => {
    if (!selectedWidget) return;
    const confirmed = await confirmAction({
      title: 'Rotate widget key?',
      message: 'Old embed scripts using the previous key will stop working immediately until updated on your website.',
      confirmLabel: 'Rotate key',
      variant: 'danger',
    });
    if (!confirmed) return;

    setRotatingKey(true);
    try {
      const res = await webWidgetAPI.rotateKey(selectedWidget._id);
      const updated = res.data?.data?.widget;
      if (updated) {
        setWidgets((prev) => prev.map((w) => (w._id === updated._id ? updated : w)));
        toast.success('Widget key rotated. Update the embed script on your site.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not rotate widget key.');
    } finally {
      setRotatingKey(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedWidget) return;
    const confirmed = await confirmAction({
      title: 'Delete Web Bot?',
      message: `Remove "${selectedWidget.name}" permanently? Any website embedding this script will stop showing the chat icon.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      await webWidgetAPI.remove(selectedWidget._id);
      const remaining = widgets.filter((w) => w._id !== selectedWidget._id);
      setWidgets(remaining);
      if (remaining.length > 0) {
        setSelectedId(remaining[0]._id);
        hydrateForm(remaining[0]);
        setIsCreating(false);
      } else {
        handleStartCreate();
      }
      toast.success('Web Bot deleted.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete Web Bot.');
    }
  };

  const embedOrigin = resolveEmbedOrigin();
  const embedSnippet = selectedWidget
    ? `<script src="${embedOrigin}/widget.js" data-key="${selectedWidget.publicKey}" async></script>`
    : '';

  const copyText = async (text, setter, msg) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      toast.success(msg);
      setTimeout(() => setter(false), 1800);
    } catch {
      toast.error('Copy failed. Please select and copy manually.');
    }
  };

  const previewPrompts = form.quickPromptsText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 5);

  const allowedDomainList = form.allowedDomainsText
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const safeIcon = isSafePreviewUrl(form.iconUrl) ? form.iconUrl.trim() : '';
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(form.brandColor) ? form.brandColor : '#FF6A00';
  const resolvedBtnPx =
    form.buttonSize === 'custom'
      ? clampNum(form.customButtonSize, 36, 96, 56)
      : form.buttonSize === 'lg'
        ? 64
        : form.buttonSize === 'sm'
          ? 48
          : 56;
  const resolvedPanelW = clampNum(form.panelWidth, 280, 520, 360);
  const resolvedPanelH = clampNum(form.panelHeight, 340, 760, 520);
  const resolvedOffsetX = clampNum(form.offsetX, 0, 200, 20);
  const resolvedOffsetY = clampNum(form.offsetY, 0, 200, 20);
  const isPreviewLeft = form.position === 'bottom-left' || form.position === 'top-left';
  const isPreviewTop = form.position === 'top-left' || form.position === 'top-right';

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#FF6A00]" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Globe className="w-6 h-6 text-[#FF6A00]" />
            Web &amp; E-Commerce Bot
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Add a custom-branded floating chat icon to Shopify, WooCommerce, or any website — synced straight to Live Inbox.
          </p>
        </div>
        <button
          type="button"
          onClick={handleStartCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] text-white text-sm font-medium transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Web Bot
        </button>
      </div>

      {/* Widget Selector Tabs */}
      {widgets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {widgets.map((w) => {
            const active = !isCreating && w._id === selectedId;
            return (
              <button
                key={w._id}
                type="button"
                onClick={() => handleSelectWidget(w)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors flex items-center gap-2 ${
                  active
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                    : 'bg-white dark:bg-white/5 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-[#FF6A00]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: w.isActive ? '#10B981' : '#94A3B8' }}
                />
                <span className="truncate max-w-[180px]">{w.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Configuration Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 rounded-xl p-5 sm:p-6 space-y-6"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {isCreating ? 'Create Website Chat Bot' : 'Bot Appearance & Security'}
              </h2>
              {selectedWidget && !isCreating && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {selectedWidget.stats?.totalConversations || 0} chats · {selectedWidget.stats?.totalMessages || 0} messages
                </p>
              )}
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                className="w-4 h-4 accent-[#FF6A00] rounded"
              />
              Active
            </label>
          </div>

          {/* Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Widget Name (Internal)
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Shopify Main Store"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Header Title (Visible to Visitors)
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.botName}
                onChange={(e) => setForm((p) => ({ ...p, botName: e.target.value }))}
                placeholder="Store Assistant"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
              />
            </div>
          </div>

          {/* Linked AI Agent */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Connected AI Agent
            </label>
            <select
              value={form.agent}
              onChange={(e) => setForm((p) => ({ ...p, agent: e.target.value }))}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
            >
              <option value="">Default Workspace Agent</option>
              {agents.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.name} ({a.aiProvider || 'ai'}) {a.isActive ? '' : '— paused'}
                </option>
              ))}
            </select>
          </div>

          {/* Custom Icon */}
          <div className="border-t border-slate-200 dark:border-white/10 pt-5 space-y-3">
            <label className="block text-sm font-medium text-slate-900 dark:text-white">
              Custom Launcher Icon
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center overflow-hidden shrink-0 border border-slate-200 dark:border-white/10"
                style={{ backgroundColor: safeColor }}
              >
                {safeIcon ? (
                  <img src={safeIcon} alt="Bot icon" className="w-full h-full object-cover" />
                ) : (
                  <MessageSquare className="w-6 h-6 text-white" />
                )}
              </div>
              <div className="flex-1 space-y-2">
                <input
                  type="url"
                  value={form.iconUrl}
                  onChange={(e) => setForm((p) => ({ ...p, iconUrl: e.target.value }))}
                  placeholder="Paste HTTPS icon/logo URL (PNG, JPG, WebP, GIF)"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleIconUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingIcon || !selectedWidget || isCreating}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#FF6A00] disabled:opacity-50"
                  >
                    {uploadingIcon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    Upload Image (max 2MB)
                  </button>
                  {form.iconUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, iconUrl: '' }))}
                      className="text-xs text-slate-500 hover:text-red-500"
                    >
                      Reset to default icon
                    </button>
                  )}
                </div>
                {isCreating && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Save once to enable direct file upload, or paste an HTTPS URL now.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Color, Position, Icon Size */}
          <div className="space-y-5 border-t border-slate-200 dark:border-white/10 pt-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Brand Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={safeColor}
                    onChange={(e) => setForm((p) => ({ ...p, brandColor: e.target.value }))}
                    className="w-9 h-9 rounded-md border border-slate-200 dark:border-white/10 bg-transparent cursor-pointer"
                  />
                  <input
                    type="text"
                    maxLength={7}
                    value={form.brandColor}
                    onChange={(e) => setForm((p) => ({ ...p, brandColor: e.target.value }))}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  />
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  {COLOR_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => setForm((p) => ({ ...p, brandColor: hex }))}
                      className={`w-4 h-4 rounded-full border ${
                        form.brandColor.toLowerCase() === hex.toLowerCase()
                          ? 'border-slate-900 dark:border-white scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Corner Position
                </label>
                <select
                  value={form.position}
                  onChange={(e) => setForm((p) => ({ ...p, position: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                >
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="top-right">Top Right</option>
                  <option value="top-left">Top Left</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Icon Size
                </label>
                <select
                  value={form.buttonSize}
                  onChange={(e) => setForm((p) => ({ ...p, buttonSize: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                >
                  <option value="sm">Small (48px)</option>
                  <option value="md">Medium (56px)</option>
                  <option value="lg">Large (64px)</option>
                  <option value="custom">Custom (px)</option>
                </select>
              </div>
            </div>

            {/* Custom Icon Size + Custom Panel Dimensions + Position Offsets */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {form.buttonSize === 'custom' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Icon px (36–96)
                  </label>
                  <input
                    type="number"
                    min={36}
                    max={96}
                    value={form.customButtonSize}
                    onChange={(e) => setForm((p) => ({ ...p, customButtonSize: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Chat Width px (280–520)
                </label>
                <input
                  type="number"
                  min={280}
                  max={520}
                  value={form.panelWidth}
                  onChange={(e) => setForm((p) => ({ ...p, panelWidth: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Chat Height px (340–760)
                </label>
                <input
                  type="number"
                  min={340}
                  max={760}
                  value={form.panelHeight}
                  onChange={(e) => setForm((p) => ({ ...p, panelHeight: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isPreviewLeft ? 'Left' : 'Right'} Offset px
                </label>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={form.offsetX}
                  onChange={(e) => setForm((p) => ({ ...p, offsetX: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {isPreviewTop ? 'Top' : 'Bottom'} Offset px
                </label>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={form.offsetY}
                  onChange={(e) => setForm((p) => ({ ...p, offsetY: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">Size presets:</span>
                {SIZE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setForm((p) => ({ ...p, panelWidth: preset.width, panelHeight: preset.height }))
                    }
                    className={`px-2.5 py-1 rounded-md text-xs border transition-colors ${
                      resolvedPanelW === preset.width && resolvedPanelH === preset.height
                        ? 'border-[#FF6A00] text-[#FF6A00] bg-[#FF6A00]/10'
                        : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-[#FF6A00]'
                    }`}
                  >
                    {preset.label} ({preset.width}×{preset.height})
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.showPoweredBy}
                  onChange={(e) => setForm((p) => ({ ...p, showPoweredBy: e.target.checked }))}
                  className="w-4 h-4 accent-[#FF6A00] rounded"
                />
                Show &ldquo;Powered by Graxion&rdquo;
              </label>
            </div>
          </div>

          {/* Messages & Quick Prompts */}
          <div className="space-y-4 border-t border-slate-200 dark:border-white/10 pt-5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Welcome Message
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={form.welcomeMessage}
                onChange={(e) => setForm((p) => ({ ...p, welcomeMessage: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Input Placeholder
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.placeholder}
                  onChange={(e) => setForm((p) => ({ ...p, placeholder: e.target.value }))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Quick Prompts (1 per line, max 5)
                </label>
                <textarea
                  rows={3}
                  value={form.quickPromptsText}
                  onChange={(e) => setForm((p) => ({ ...p, quickPromptsText: e.target.value }))}
                  placeholder={'Track my order\nShipping info\nTalk to support'}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
            </div>
          </div>

          {/* Domain Allowlist Security */}
          <div className="border-t border-slate-200 dark:border-white/10 pt-5 space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              Allowed Website Domains
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only these domains can load and chat with this bot (one per line, supports wildcards like <code className="font-mono">*.myshopify.com</code>).
            </p>
            <textarea
              rows={2}
              value={form.allowedDomainsText}
              onChange={(e) => setForm((p) => ({ ...p, allowedDomainsText: e.target.value }))}
              placeholder={'mystore.com\n*.myshopify.com'}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
            />
            {allowedDomainList.length === 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Add your store domain before going live so other sites cannot reuse your embed key.
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-white/10">
            <div className="flex items-center gap-2">
              {selectedWidget && !isCreating && (
                <>
                  <button
                    type="button"
                    onClick={handleRotateKey}
                    disabled={rotatingKey}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-amber-500 hover:text-amber-600 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rotatingKey ? 'animate-spin' : ''}`} />
                    Rotate Key
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-medium text-red-600 dark:text-red-400 hover:border-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </>
              )}
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#FF6A00] hover:bg-[#e85f00] text-white text-sm font-medium transition-colors disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isCreating ? 'Create Bot' : 'Save Changes'}
            </button>
          </div>
        </form>

        {/* Right: Embed Code + Live Preview */}
        <div className="lg:col-span-5 space-y-6">
          {/* Embed Code Box */}
          <div className="bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                1-Line Embed Code
              </h2>
              {selectedWidget && !isCreating && (
                <button
                  type="button"
                  onClick={() => copyText(embedSnippet, setCopiedCode, 'Embed code copied!')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>
            {selectedWidget && !isCreating ? (
              <>
                <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                  {embedSnippet}
                </pre>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="truncate font-mono">Key: {selectedWidget.publicKey}</span>
                  <button
                    type="button"
                    onClick={() => copyText(selectedWidget.publicKey, setCopiedKey, 'Widget key copied!')}
                    className="hover:text-[#FF6A00] shrink-0 ml-2"
                  >
                    {copiedKey ? 'Copied' : 'Copy key'}
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Paste right before <code className="font-mono">&lt;/body&gt;</code> in Shopify <code className="font-mono">theme.liquid</code>, WooCommerce footer, or any HTML page.
                </p>
              </>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Save your bot to generate a unique public widget key and embed script.
              </p>
            )}
          </div>

          {/* Live Preview */}
          <div
            className={`bg-slate-100 dark:bg-[#070B14] border border-slate-200 dark:border-white/10 rounded-xl p-7 min-h-[480px] flex flex-col relative overflow-hidden ${
              isPreviewTop ? 'justify-start' : 'justify-end'
            }`}
          >
            <div className="absolute top-3 left-4 right-4 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pointer-events-none">
              <span>Live Preview · {POSITION_LABELS[form.position] || 'Bottom Right'}</span>
              <span className="font-mono">
                {resolvedPanelW}×{resolvedPanelH} · {resolvedBtnPx}px · ({resolvedOffsetX}, {resolvedOffsetY})
              </span>
            </div>

            <div
              className={`flex flex-col gap-3 mt-8 ${
                isPreviewLeft ? 'items-start' : 'items-end'
              }`}
            >
              {isPreviewTop && (
                <div
                  className={`gx-wave-btn-wrap ${previewOpen ? 'is-open' : ''}`}
                  style={{ '--gx-wave-color': safeColor }}
                >
                  <span className="gx-wave-ring r1" aria-hidden="true" />
                  <span className="gx-wave-ring r2" aria-hidden="true" />
                  <span className="gx-wave-ring r3" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setPreviewOpen((v) => !v)}
                    className="relative z-10 rounded-full text-white shadow-lg flex items-center justify-center overflow-hidden transition-shadow hover:shadow-xl shrink-0"
                    style={{
                      width: `${resolvedBtnPx}px`,
                      height: `${resolvedBtnPx}px`,
                      backgroundColor: safeColor,
                    }}
                    aria-label="Toggle preview widget"
                  >
                    {previewOpen ? (
                      <X style={{ width: `${Math.round(resolvedBtnPx * 0.4)}px`, height: `${Math.round(resolvedBtnPx * 0.4)}px` }} />
                    ) : safeIcon ? (
                      <img src={safeIcon} alt="Bot icon" className="w-full h-full object-cover pointer-events-none" />
                    ) : (
                      <MessageSquare style={{ width: `${Math.round(resolvedBtnPx * 0.43)}px`, height: `${Math.round(resolvedBtnPx * 0.43)}px` }} />
                    )}
                  </button>
                </div>
              )}

              {previewOpen && (
                <div
                  className="w-full bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden text-slate-900 flex flex-col"
                  style={{
                    maxWidth: `${Math.min(resolvedPanelW, 380)}px`,
                    height: `${Math.min(Math.round(resolvedPanelH * 0.72), 420)}px`,
                  }}
                >
                  <div
                    className="px-4 py-3 text-white flex items-center justify-between gap-2 shrink-0"
                    style={{ backgroundColor: safeColor }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center overflow-hidden shrink-0">
                        {safeIcon ? (
                          <img src={safeIcon} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <MessageSquare className="w-4 h-4 text-white" />
                        )}
                      </div>
                      <span className="text-sm font-semibold truncate">
                        {form.botName || 'Store Assistant'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(false)}
                      className="p-1 rounded-md bg-white/15 hover:bg-white/25"
                      aria-label="Minimize preview"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex-1 p-3.5 bg-slate-50 space-y-2.5 overflow-y-auto">
                    <div className="bg-white border border-slate-200 rounded-xl rounded-bl-sm px-3 py-2 text-xs text-slate-800 max-w-[85%] leading-relaxed">
                      {form.welcomeMessage || 'Hi! How can I help you today?'}
                    </div>
                    <div
                      className="ml-auto text-white rounded-xl rounded-br-sm px-3 py-2 text-xs max-w-[80%]"
                      style={{ backgroundColor: safeColor }}
                    >
                      Do you offer cash on delivery?
                    </div>
                  </div>

                  {previewPrompts.length > 0 && (
                    <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-100 flex flex-wrap gap-1.5 shrink-0">
                      {previewPrompts.map((p, idx) => (
                        <span
                          key={`${p}-${idx}`}
                          className="text-[11px] px-2.5 py-1 rounded-md bg-white border border-slate-300 text-slate-700"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="px-3 py-2.5 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0">
                    <div className="flex-1 min-w-0 text-xs text-slate-400 border border-slate-200 rounded-lg px-3 py-2 truncate">
                      {form.placeholder || 'Type your message...'}
                    </div>
                    <div
                      className="w-8 h-8 rounded-lg text-white flex items-center justify-center shrink-0"
                      style={{ backgroundColor: safeColor }}
                    >
                      <Send className="w-3.5 h-3.5" />
                    </div>
                  </div>

                  {form.showPoweredBy && (
                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 shrink-0">
                      <span>Powered by</span>
                      <img
                        src="/favicon.png"
                        alt="Graxion"
                        className="w-3.5 h-3.5 object-contain rounded-[3px]"
                      />
                      <span className="font-bold text-slate-900">Graxion</span>
                    </div>
                  )}
                </div>
              )}

              {!isPreviewTop && (
                <div
                  className={`gx-wave-btn-wrap ${previewOpen ? 'is-open' : ''}`}
                  style={{ '--gx-wave-color': safeColor }}
                >
                  <span className="gx-wave-ring r1" aria-hidden="true" />
                  <span className="gx-wave-ring r2" aria-hidden="true" />
                  <span className="gx-wave-ring r3" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setPreviewOpen((v) => !v)}
                    className="relative z-10 rounded-full text-white shadow-lg flex items-center justify-center overflow-hidden transition-shadow hover:shadow-xl shrink-0"
                    style={{
                      width: `${resolvedBtnPx}px`,
                      height: `${resolvedBtnPx}px`,
                      backgroundColor: safeColor,
                    }}
                    aria-label="Toggle preview widget"
                  >
                    {previewOpen ? (
                      <X style={{ width: `${Math.round(resolvedBtnPx * 0.4)}px`, height: `${Math.round(resolvedBtnPx * 0.4)}px` }} />
                    ) : safeIcon ? (
                      <img src={safeIcon} alt="Bot icon" className="w-full h-full object-cover pointer-events-none" />
                    ) : (
                      <MessageSquare style={{ width: `${Math.round(resolvedBtnPx * 0.43)}px`, height: `${Math.round(resolvedBtnPx * 0.43)}px` }} />
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
