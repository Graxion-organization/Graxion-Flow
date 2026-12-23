import React, { useMemo, useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bot,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Link2,
  MessageSquare,
  Send,
  ExternalLink,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  Eye,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../services/api';

const META_TITLE_MAX = 20;
const META_BUTTON_TEMPLATE_MAX = 3;
const META_QUICK_REPLY_MAX = 13;
const META_TEMPLATE_TEXT_MAX = 640;
const META_DM_TEXT_MAX = 990;

const ACTION_TYPES = [
  { id: 'send_message', label: 'Send Message', needsUrl: false, placeholder: 'Write the reply sent when user taps this button...' },
  { id: 'open_url', label: 'Open Website / URL', needsUrl: true, urlPlaceholder: 'https://yoursite.com/register', placeholder: 'Optional instructions sent before the website button...' },
  { id: 'open_telegram', label: 'Open Telegram Link', needsUrl: true, urlPlaceholder: 'https://t.me/yourchannel or @yourchannel', placeholder: 'Optional Telegram joining instructions...' },
  { id: 'open_custom_link', label: 'Open Custom Link', needsUrl: true, urlPlaceholder: 'https://example.com/support', placeholder: 'Optional message sent with the custom link button...' },
];

const URL_ACTIONS = new Set(['open_url', 'open_telegram', 'open_custom_link']);

const makeButtonId = () => `btn_${Math.random().toString(36).slice(2, 10)}`;

const createEmptyButton = (order = 0) => ({
  buttonId: makeButtonId(),
  title: '',
  actionType: 'send_message',
  responseMessage: '',
  url: '',
  urlButtonTitle: '',
  order,
  clickCount: 0,
});

const getActionMeta = (actionType) =>
  ACTION_TYPES.find((a) => a.id === actionType) || ACTION_TYPES[0];

const getDisplayUrl = (raw, actionType) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (actionType === 'open_telegram' && /^@[a-zA-Z0-9_]{4,64}$/.test(trimmed)) {
    return `https://t.me/${trimmed.slice(1)}`;
  }
  if (actionType === 'open_telegram' && /^(t\.me|telegram\.me)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
};

const isSafePreviewUrl = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export default function AutoDmBuilderModal({
  isOpen,
  onClose,
  selectedAccount,
  targetMedia,
  config,
  setConfig,
  onSave,
  saving,
}) {
  const [expandedId, setExpandedId] = useState(null);
  const [previewHistory, setPreviewHistory] = useState([]);
  const [showTestPanel, setShowTestPanel] = useState(false);
  const [testRecipientId, setTestRecipientId] = useState('');
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const buttons = useMemo(
    () => (Array.isArray(config?.buttons) ? config.buttons : []),
    [config?.buttons]
  );

  const latestOpenValuesRef = useRef({ testRecipientId: '', firstButtonId: null });
  latestOpenValuesRef.current = {
    testRecipientId: config?.testRecipientId || '',
    firstButtonId: buttons.length > 0 ? buttons[0].buttonId : null,
  };

  // Sync preview recipient convenience field when modal opens
  useEffect(() => {
    if (isOpen) {
      setPreviewHistory([]);
      setTestResult(null);
      setShowTestPanel(false);
      setTestRecipientId(latestOpenValuesRef.current.testRecipientId);
      setExpandedId((prev) => prev || latestOpenValuesRef.current.firstButtonId);
    }
  }, [isOpen, targetMedia?.id]);

  const effectiveFormat = useMemo(() => {
    if (buttons.length === 0) return 'text';
    const pref = config?.templateType || 'auto';
    const hasDirectUrl = buttons.some(
      (b) => URL_ACTIONS.has(b.actionType) && b.url?.trim() && !b.responseMessage?.trim()
    );
    if (pref === 'quick_reply') return 'quick_reply';
    if (pref === 'button_template') {
      return buttons.length <= META_BUTTON_TEMPLATE_MAX ? 'button_template' : 'generic_template';
    }
    if (buttons.length > META_BUTTON_TEMPLATE_MAX && !hasDirectUrl) return 'quick_reply';
    if (buttons.length <= META_BUTTON_TEMPLATE_MAX) return 'button_template';
    return 'generic_template';
  }, [buttons, config?.templateType]);

  const maxMessageChars =
    effectiveFormat === 'button_template' ? META_TEMPLATE_TEXT_MAX : META_DM_TEXT_MAX;

  const updateButtons = (nextButtons) => {
    const indexed = nextButtons.map((b, idx) => ({ ...b, order: idx }));
    const first = indexed[0] || null;
    setConfig((prev) => ({
      ...prev,
      buttons: indexed,
      hasButton: indexed.length > 0,
      buttonText: first ? first.title : '',
      buttonNextMessage: first ? first.responseMessage : '',
      buttonNextLink: first ? first.url : '',
    }));
  };

  const handleAddButton = () => {
    if (buttons.length >= META_QUICK_REPLY_MAX) {
      toast.error(`Meta allows a maximum of ${META_QUICK_REPLY_MAX} buttons per Instagram DM.`);
      return;
    }
    const nextBtn = createEmptyButton(buttons.length);
    updateButtons([...buttons, nextBtn]);
    setExpandedId(nextBtn.buttonId);
  };

  const handleUpdateButton = (buttonId, patch) => {
    const next = buttons.map((b) => (b.buttonId === buttonId ? { ...b, ...patch } : b));
    updateButtons(next);
  };

  const handleDeleteButton = (buttonId) => {
    const next = buttons.filter((b) => b.buttonId !== buttonId);
    updateButtons(next);
    if (expandedId === buttonId) {
      setExpandedId(next[0]?.buttonId || null);
    }
    setPreviewHistory([]);
  };

  const handleMoveButton = (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= buttons.length) return;
    const copy = [...buttons];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    updateButtons(copy);
  };

  const handleSimulateButtonClick = (btn) => {
    const label = btn.title?.trim() || 'Untitled Button';
    const actionUrl = getDisplayUrl(btn.url, btn.actionType);
    const hasRespText = Boolean(btn.responseMessage?.trim());
    const hasSafeUrl = Boolean(actionUrl && isSafePreviewUrl(actionUrl));

    // Pure URL button opens link directly
    if (URL_ACTIONS.has(btn.actionType) && hasSafeUrl && !hasRespText) {
      setPreviewHistory((prev) => [
        ...prev,
        {
          id: `${Date.now()}_tap`,
          kind: 'user_tap',
          text: label,
        },
        {
          id: `${Date.now()}_link`,
          kind: 'system_link',
          text: `Opens ${btn.actionType === 'open_telegram' ? 'Telegram' : 'external link'}: ${actionUrl}`,
        },
      ]);
      return;
    }

    const replyText =
      btn.responseMessage?.trim() ||
      (hasSafeUrl
        ? btn.actionType === 'open_telegram'
          ? 'Tap the button below to join on Telegram.'
          : 'Tap the button below to open the link.'
        : 'No response message configured for this button yet.');

    setPreviewHistory((prev) => [
      ...prev,
      { id: `${Date.now()}_tap`, kind: 'user_tap', text: label },
      {
        id: `${Date.now()}_reply`,
        kind: 'bot_reply',
        text: replyText,
        url: hasSafeUrl ? actionUrl : '',
        urlButtonTitle:
          btn.urlButtonTitle?.trim() ||
          btn.title?.trim() ||
          (btn.actionType === 'open_telegram' ? 'Open Telegram' : 'Open Link'),
      },
    ]);
  };

  const handleTest = async (mode = 'preview') => {
    if (!selectedAccount?._id) {
      toast.error('Select an Instagram account first.');
      return;
    }
    if (!config?.dmMessage?.trim()) {
      toast.error('Enter the initial DM message before testing.');
      return;
    }
    if (mode === 'send' && !testRecipientId.trim()) {
      toast.error('Enter an Instagram recipient ID (IGSID) to send a live test DM.');
      return;
    }

    setTestLoading(true);
    setTestResult(null);
    try {
      const res = await api.post('/post-automations/test', {
        accountId: selectedAccount._id,
        automationId: config?._id || null,
        dmMessage: config.dmMessage,
        templateType: config.templateType || 'auto',
        buttons: buttons.map((b, idx) => ({ ...b, order: idx })),
        mediaThumbnail: targetMedia?.thumbnail_url || targetMedia?.media_url || '',
        recipientId: mode === 'send' ? testRecipientId.trim() : '',
      });
      setTestResult(res.data);
      if (mode === 'send') {
        toast.success(`Test DM confirmed by Meta (${res.data?.data?.deliveryFormat || 'interactive'})`);
      } else {
        toast.success(`Meta payload validated (${res.data?.data?.format || 'text'})`);
      }
    } catch (err) {
      const message = err.response?.data?.message || 'Test request failed';
      setTestResult({ status: 'fail', message });
      toast.error(message);
    } finally {
      setTestLoading(false);
    }
  };

  if (!isOpen) return null;

  const formatLabel =
    effectiveFormat === 'button_template'
      ? 'Button Template'
      : effectiveFormat === 'generic_template'
      ? 'Generic Carousel'
      : effectiveFormat === 'quick_reply'
      ? 'Quick Replies'
      : 'Plain Text DM';

  const accountHandle = selectedAccount?.igUsername
    ? `@${selectedAccount.igUsername}`
    : 'your_account';

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18 }}
        className="bg-slate-50 dark:bg-[#0f172a] rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-[#FF6A00] text-white flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {config?.scope === 'future_reels' ? 'Default Next-Reels Auto-DM Rule' : 'Instagram Auto-DM Builder'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {accountHandle} · {formatLabel} · <span className="tabular-nums">{buttons.length}</span> {buttons.length === 1 ? 'button' : 'buttons'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a]">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {config.isActive ? 'Active' : 'Paused'}
              </span>
              <button
                type="button"
                aria-label="Toggle automation active state"
                onClick={() => setConfig({ ...config, isActive: !config.isActive })}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  config.isActive ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    config.isActive ? 'translate-x-[18px]' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT: Editor Column */}
          <div className="lg:col-span-7 xl:col-span-8 lg:overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-6">
            {/* Trigger & Public Reply */}
            <section className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  1. Trigger and public comment reply
                </h3>
                {config?.scope === 'future_reels' ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FF6A00] bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 px-2.5 py-0.5 rounded-full shrink-0">
                    <Sparkles className="w-3 h-3" />
                    Auto-Apply: Next Reels
                  </span>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Post ID: <span className="font-mono tabular-nums">{String(targetMedia?.id || '').slice(-8)}</span>
                  </span>
                )}
              </div>

              {config?.scope === 'future_reels' && (
                <div className="rounded-xl border border-orange-200 dark:border-orange-500/30 bg-orange-50/70 dark:bg-orange-500/10 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Rule name (optional)
                      </label>
                      <input
                        type="text"
                        value={config.ruleName || ''}
                        onChange={(e) => setConfig({ ...config, ruleName: e.target.value })}
                        placeholder="e.g. Default Reel Guide DM"
                        className="w-full bg-white dark:bg-[#0b1220] border border-orange-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Auto-apply to new uploads
                      </label>
                      <select
                        value={config.applyToMediaTypes || 'REELS_ONLY'}
                        onChange={(e) => setConfig({ ...config, applyToMediaTypes: e.target.value })}
                        className="w-full bg-white dark:bg-[#0b1220] border border-orange-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                      >
                        <option value="REELS_ONLY">Reels & Videos only</option>
                        <option value="ALL">All Posts (Reels, Photos & Carousels)</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-[11px] text-orange-800 dark:text-orange-200 leading-relaxed">
                    Ye rule sirf activation ke <strong>baad upload ki gayi nayi posts/reels</strong> par automatic lagega — purani reels par galti se spam DM nahi jayega.
                  </p>
                  {config._id && (config.linkedNonCustomCount || 0) > 0 && (
                    <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(config.syncLinkedNonCustom)}
                        onChange={(e) => setConfig({ ...config, syncLinkedNonCustom: e.target.checked })}
                        className="mt-0.5 rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
                      />
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Update <strong className="tabular-nums">{config.linkedNonCustomCount}</strong> linked post(s) jinka keyword custom change nahi hua hai (customized reels safe rahengi).
                      </span>
                    </label>
                  )}
                </div>
              )}

              {config?.scope !== 'future_reels' && config?.sourceTemplateId && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 px-3.5 py-2.5 text-xs text-indigo-800 dark:text-indigo-200 leading-relaxed">
                  {config.isCustomized
                    ? 'Ye post customized hai — iska keyword ya message default rule se alag hai aur future template updates se overwrite nahi hoga.'
                    : 'Ye rule default template se linked hai. Agar aap yaha keyword ya message badal kar Save karoge to sirf isi reel par change hoga.'}
                </div>
              )}

              {config?.scope !== 'future_reels' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Rule name (optional)
                  </label>
                  <input
                    type="text"
                    value={config.ruleName || ''}
                    onChange={(e) => setConfig({ ...config, ruleName: e.target.value })}
                    placeholder="e.g. Free PDF Offer"
                    className="w-full bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Trigger condition
                  </label>
                  <select
                    value={config.triggerType}
                    onChange={(e) => setConfig({ ...config, triggerType: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  >
                    <option value="ALL_COMMENTS">Reply to all comments</option>
                    <option value="KEYWORD">Reply only to specific keywords</option>
                  </select>
                </div>

                {config.triggerType === 'KEYWORD' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                      Keywords (comma separated)
                    </label>
                    <input
                      type="text"
                      value={config.keywords}
                      onChange={(e) => setConfig({ ...config, keywords: e.target.value })}
                      placeholder="LINK, INFO, PRICE"
                      className="w-full bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Public comment reply
                </label>
                <input
                  type="text"
                  value={config.commentReply}
                  onChange={(e) => setConfig({ ...config, commentReply: e.target.value })}
                  placeholder="Sent you a DM with the details!"
                  className="w-full bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                />
              </div>
            </section>

            {/* Initial DM Message */}
            <section className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  2. Initial Auto-DM message
                </h3>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    (config.dmMessage?.length || 0) > maxMessageChars
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {config.dmMessage?.length || 0} / {maxMessageChars}
                </span>
              </div>

              <textarea
                value={config.dmMessage}
                onChange={(e) => setConfig({ ...config, dmMessage: e.target.value })}
                placeholder={'Thank you for your interest!\nHow would you like to get started?'}
                rows={3}
                className="w-full bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00] custom-scrollbar"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Interactive format
                  </label>
                  <select
                    value={config.templateType || 'auto'}
                    onChange={(e) => setConfig({ ...config, templateType: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  >
                    <option value="auto">Auto (recommended Meta format)</option>
                    <option value="button_template">Button Template (up to 3 buttons, supports URLs)</option>
                    <option value="quick_reply">Quick Replies (up to 13 tap buttons)</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Sent via official Meta templates with automatic Quick Reply fallback if a private reply restricts button templates.
                  </p>
                </div>
              </div>
            </section>

            {/* Interactive Buttons Builder */}
            <section className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    3. Interactive buttons
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure a separate response or destination URL for each button. Only the clicked button runs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddButton}
                  disabled={buttons.length >= META_QUICK_REPLY_MAX}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-[#FF6A00] dark:hover:bg-[#FF6A00]/90 disabled:opacity-40 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Button
                </button>
              </div>

              {buttons.length > META_BUTTON_TEMPLATE_MAX && effectiveFormat === 'generic_template' && (
                <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg px-3 py-2 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Meta Button Templates hold up to 3 buttons per card, so {buttons.length} buttons with direct URLs will be sent as an official Generic Template carousel.
                  </span>
                </div>
              )}

              {buttons.length === 0 ? (
                <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center space-y-2">
                  <MessageSquare className="w-6 h-6 mx-auto text-slate-400" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No interactive buttons added yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Add buttons like Register Now, Join Telegram, or Contact Support so users tap once to receive tailored instructions or open a link.
                  </p>
                  <button
                    type="button"
                    onClick={handleAddButton}
                    className="inline-flex items-center gap-1.5 mt-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-800 dark:text-white transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add First Button
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {buttons.map((btn, idx) => {
                    const isExpanded = expandedId === btn.buttonId;
                    const actionMeta = getActionMeta(btn.actionType);
                    const titleLen = Array.from(btn.title || '').length;
                    const titleTooLong = titleLen > META_TITLE_MAX;

                    return (
                      <div key={btn.buttonId} className="bg-white dark:bg-[#0d1424]">
                        {/* Compact Row Header */}
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : btn.buttonId)}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                          >
                            <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {btn.title?.trim() || 'Untitled button'}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {actionMeta.label}
                                {btn.clickCount > 0 ? ` · ${btn.clickCount} clicks` : ''}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveButton(idx, -1)}
                              disabled={idx === 0}
                              title="Move up"
                              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveButton(idx, 1)}
                              disabled={idx === buttons.length - 1}
                              title="Move down"
                              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteButton(btn.buttonId)}
                              title="Delete button"
                              className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : btn.buttonId)}
                              title={isExpanded ? 'Collapse' : 'Edit'}
                              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        {/* Expandable Editor Fields */}
                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.14 }}
                              className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-3 bg-slate-50/60 dark:bg-black/20"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                      Button title
                                    </label>
                                    <span
                                      className={`text-[11px] font-mono tabular-nums ${
                                        titleTooLong ? 'text-rose-600 font-semibold' : 'text-slate-400'
                                      }`}
                                    >
                                      {titleLen}/{META_TITLE_MAX}
                                    </span>
                                  </div>
                                  <input
                                    type="text"
                                    value={btn.title}
                                    maxLength={META_TITLE_MAX}
                                    onChange={(e) => handleUpdateButton(btn.buttonId, { title: e.target.value })}
                                    placeholder="e.g. Register Now"
                                    className="w-full bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                                  />
                                </div>

                                <div>
                                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                    Action type
                                  </label>
                                  <select
                                    value={btn.actionType}
                                    onChange={(e) => handleUpdateButton(btn.buttonId, { actionType: e.target.value })}
                                    className="w-full bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                                  >
                                    {ACTION_TYPES.map((type) => (
                                      <option key={type.id} value={type.id}>
                                        {type.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div>
                                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                  {actionMeta.needsUrl
                                    ? 'Follow-up message (leave blank to open URL directly on tap)'
                                    : 'Response message (sent only when this button is tapped)'}
                                </label>
                                <textarea
                                  rows={2}
                                  value={btn.responseMessage || ''}
                                  onChange={(e) => handleUpdateButton(btn.buttonId, { responseMessage: e.target.value })}
                                  placeholder={actionMeta.placeholder}
                                  className="w-full bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00] custom-scrollbar"
                                />
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="sm:col-span-2">
                                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                    {actionMeta.needsUrl ? 'Destination URL (required)' : 'Attach link button (optional)'}
                                  </label>
                                  <div className="relative">
                                    <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                      type="text"
                                      value={btn.url || ''}
                                      onChange={(e) => handleUpdateButton(btn.buttonId, { url: e.target.value })}
                                      placeholder={actionMeta.urlPlaceholder || 'https://yoursite.com/details'}
                                      className="w-full bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                    Link button label
                                  </label>
                                  <input
                                    type="text"
                                    maxLength={META_TITLE_MAX}
                                    value={btn.urlButtonTitle || ''}
                                    onChange={(e) => handleUpdateButton(btn.buttonId, { urlButtonTitle: e.target.value })}
                                    placeholder="Open Link"
                                    className="w-full bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-between pt-1">
                                <span className="text-[11px] font-mono text-slate-400">
                                  ID: {btn.buttonId}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleSimulateButtonClick(btn)}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Preview click
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Test & Payload Validation Panel */}
            {showTestPanel && (
              <section className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Test Auto-DM delivery
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowTestPanel(false)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                  >
                    Hide
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={testRecipientId}
                    onChange={(e) => setTestRecipientId(e.target.value)}
                    placeholder="Optional recipient IGSID for live test DM..."
                    className="flex-1 bg-slate-50 dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  />
                  <button
                    type="button"
                    onClick={() => handleTest('preview')}
                    disabled={testLoading}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                  >
                    Validate Payload
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTest('send')}
                    disabled={testLoading || !testRecipientId.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    {testLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Send Test DM
                  </button>
                </div>

                {testResult && (
                  <div
                    className={`rounded-lg p-3 text-xs border ${
                      testResult.status === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200'
                        : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-200'
                    }`}
                  >
                    {testResult.status === 'success' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <CheckCircle2 className="w-4 h-4" />
                          {testResult.mode === 'sent'
                            ? `Confirmed by Meta · ID: ${testResult.data?.messageId || 'ok'} · Format: ${testResult.data?.deliveryFormat}`
                            : `Valid Meta payload · Format: ${testResult.data?.format}${testResult.data?.fallbackFormat ? ` (fallback: ${testResult.data.fallbackFormat})` : ''}`}
                        </div>
                        {testResult.mode === 'preview' && testResult.data?.initialPayload && (
                          <pre className="mt-2 p-2.5 rounded bg-white/80 dark:bg-black/40 border border-emerald-200/60 dark:border-emerald-500/20 overflow-x-auto max-h-40 font-mono text-[11px] leading-snug text-slate-800 dark:text-slate-200">
                            {JSON.stringify(testResult.data.initialPayload, null, 2)}
                          </pre>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{testResult.message}</span>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>

          {/* RIGHT: Live Instagram DM Preview Column */}
          <div className="lg:col-span-5 xl:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#090d18] p-4 sm:p-6 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-3 shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Live DM preview
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tap buttons below to test each response
                </p>
              </div>
              {previewHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPreviewHistory([])}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-white/10 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              )}
            </div>

            {/* Simulated Instagram DM Frame */}
            <div className="flex-1 min-h-[340px] max-h-[560px] flex flex-col bg-white dark:bg-[#000000] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
              {/* DM Header */}
              <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-100 dark:border-zinc-800 shrink-0">
                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 flex items-center justify-center text-white text-xs font-bold shrink-0">
                  {(selectedAccount?.igUsername || 'G').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {selectedAccount?.igUsername || 'graxion_account'}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    Instagram Direct · {formatLabel}
                  </div>
                </div>
              </div>

              {/* Chat Canvas */}
              <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
                {/* Comment Trigger Context */}
                {(() => {
                  const keywordText = Array.isArray(config?.keywords)
                    ? config.keywords.join(', ')
                    : String(config?.keywords || '');
                  return config?.triggerType === 'KEYWORD' && keywordText.trim() ? (
                    <div className="text-center text-[11px] text-slate-400 pb-1">
                      Triggered when user comments: {keywordText}
                    </div>
                  ) : null;
                })()}

                {/* Initial DM Message Card / Bubble */}
                <div className="max-w-[88%] rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 overflow-hidden">
                  <div className="px-3.5 py-2.5 text-sm text-slate-900 dark:text-zinc-100 whitespace-pre-wrap break-words leading-snug">
                    {config.dmMessage?.trim() || 'Your initial Auto-DM message will appear here...'}
                  </div>

                  {/* Interactive Button Template rendering */}
                  {buttons.length > 0 && effectiveFormat !== 'quick_reply' && (
                    <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 border-t border-slate-200/80 dark:border-zinc-800">
                      {buttons.map((btn) => {
                        const isDirectUrl =
                          URL_ACTIONS.has(btn.actionType) &&
                          Boolean(btn.url?.trim()) &&
                          !btn.responseMessage?.trim();
                        return (
                          <button
                            key={btn.buttonId}
                            type="button"
                            onClick={() => handleSimulateButtonClick(btn)}
                            className="w-full px-3.5 py-2.5 text-center text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-200/60 dark:hover:bg-zinc-800/80 transition-colors flex items-center justify-center gap-1.5"
                          >
                            <span className="truncate">{btn.title?.trim() || 'Button'}</span>
                            {isDirectUrl && <ExternalLink className="w-3 h-3 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Quick Reply Chips Rendering */}
                {buttons.length > 0 && effectiveFormat === 'quick_reply' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {buttons.map((btn) => (
                      <button
                        key={btn.buttonId}
                        type="button"
                        onClick={() => handleSimulateButtonClick(btn)}
                        className="px-3 py-1.5 rounded-full border border-blue-500/60 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-white dark:bg-zinc-950 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors"
                      >
                        {btn.title?.trim() || 'Quick Reply'}
                      </button>
                    ))}
                  </div>
                )}

                {/* Simulated Click Responses */}
                {previewHistory.map((item) => {
                  if (item.kind === 'user_tap') {
                    return (
                      <div key={item.id} className="flex justify-end">
                        <div className="max-w-[80%] px-3.5 py-2 rounded-2xl rounded-br-sm bg-blue-600 text-white text-xs font-medium">
                          {item.text}
                        </div>
                      </div>
                    );
                  }
                  if (item.kind === 'system_link') {
                    return (
                      <div key={item.id} className="text-center text-[11px] text-slate-500 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-900/70 rounded-lg px-2.5 py-1.5 break-all">
                        {item.text}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={item.id}
                      className="max-w-[88%] rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 overflow-hidden"
                    >
                      <div className="px-3.5 py-2.5 text-xs text-slate-900 dark:text-zinc-100 whitespace-pre-wrap break-words leading-relaxed">
                        {item.text}
                      </div>
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full px-3.5 py-2 border-t border-slate-200/80 dark:border-zinc-800 text-center text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-200/60 dark:hover:bg-zinc-800/80 flex items-center justify-center gap-1.5"
                        >
                          <span className="truncate">{item.urlButtonTitle}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shrink-0">
          <button
            type="button"
            onClick={() => setShowTestPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            {showTestPanel ? 'Hide Test Panel' : 'Test & Validate'}
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-semibold bg-[#FF6A00] hover:bg-[#FF6A00]/90 disabled:opacity-50 text-white transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Flow'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
