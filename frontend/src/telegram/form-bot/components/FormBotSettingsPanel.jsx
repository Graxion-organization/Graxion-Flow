import React, { useState, useEffect } from 'react';
import { Save, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formBotApi } from '../services/formBotApi';

export default function FormBotSettingsPanel({ config, bots = [], forms = [], onSaved }) {
  const [state, setState] = useState({
    enabled: false,
    formOnlyMode: false,
    telegramAccount: '',
    entryCommand: '/forms',
    defaultFormId: '',
    welcomeMessage: 'Welcome! Please choose a form below to get started.',
    cancelMessage: 'Form cancelled. Send your form command anytime to start again.',
    restartMessage: 'Restarting the form from the first question.',
    fallbackInvalidMessage: 'Please provide a valid response to continue.',
    sessionTimeoutMinutes: 60,
    allowMultipleSubmissions: true,
    notifyChatId: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!config) return;
    setState({
      enabled: Boolean(config.enabled),
      formOnlyMode: Boolean(config.formOnlyMode),
      telegramAccount: config.telegramAccount || '',
      entryCommand: config.entryCommand || '/forms',
      defaultFormId: config.defaultFormId || '',
      welcomeMessage: config.welcomeMessage || 'Welcome! Please choose a form below to get started.',
      cancelMessage: config.cancelMessage || 'Form cancelled. Send your form command anytime to start again.',
      restartMessage: config.restartMessage || 'Restarting the form from the first question.',
      fallbackInvalidMessage: config.fallbackInvalidMessage || 'Please provide a valid response to continue.',
      sessionTimeoutMinutes: config.sessionTimeoutMinutes || 60,
      allowMultipleSubmissions: config.allowMultipleSubmissions !== false,
      notifyChatId: config.notifyChatId || '',
    });
  }, [config]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await formBotApi.updateConfig({
        ...state,
        telegramAccount: state.telegramAccount || null,
        defaultFormId: state.defaultFormId || null,
      });
      toast.success('Form Bot settings saved');
      if (onSaved) onSaved(res.data?.data?.config);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101e] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/35 focus:border-[#FF6A00]';
  const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5';

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-6 space-y-6 max-w-3xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/10">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Form Bot Settings
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Independent configuration for Form Bot execution. Existing Bot Management settings remain untouched.
          </p>
        </div>
        <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={state.enabled}
            onChange={(e) => setState((s) => ({ ...s, enabled: e.target.checked }))}
            className="w-4 h-4 rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
          />
          {state.enabled ? 'Enabled' : 'Disabled'}
        </label>
      </div>

      {/* Form-Only Mode Toggle (stops AI/auto-replies on connected Telegram bot) */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0b101e]">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Form-Only Mode (Disable AI Replies)
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Stops AI and keyword auto-replies on the linked Telegram bot. Only{' '}
            <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-slate-200/70 dark:bg-white/10">/start</code>{' '}
            (opens your form again), form commands, and active form steps will respond. Other messages are still saved in Inbox.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={state.formOnlyMode}
          aria-label="Toggle Form-Only Mode"
          onClick={() =>
            setState((s) => {
              const next = !s.formOnlyMode;
              return { ...s, formOnlyMode: next, enabled: next ? true : s.enabled };
            })
          }
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/40 ${
            state.formOnlyMode ? 'bg-[#FF6A00]' : 'bg-slate-300 dark:bg-slate-600'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
              state.formOnlyMode ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelCls}>Linked Telegram Bot (Existing Connection)</label>
          <select
            value={state.telegramAccount}
            onChange={(e) => setState((s) => ({ ...s, telegramAccount: e.target.value }))}
            className={inputCls}
          >
            <option value="">All Connected Bots</option>
            {bots.map((b) => (
              <option key={b._id} value={b._id}>
                {b.botName || b.botUsername} (@{b.botUsername})
              </option>
            ))}
          </select>
          {bots.length === 0 && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
              Connect a bot once inside the Bot Management tab to use it here.
            </p>
          )}
        </div>

        <div>
          <label className={labelCls}>Entry Command</label>
          <input
            type="text"
            value={state.entryCommand}
            onChange={(e) => setState((s) => ({ ...s, entryCommand: e.target.value }))}
            placeholder="/forms"
            className={`${inputCls} font-mono text-xs`}
          />
        </div>

        <div>
          <label className={labelCls}>Session Timeout (minutes)</label>
          <input
            type="number"
            min={5}
            max={1440}
            value={state.sessionTimeoutMinutes}
            onChange={(e) =>
              setState((s) => ({ ...s, sessionTimeoutMinutes: Number(e.target.value) || 60 }))
            }
            className={`${inputCls} tabular-nums`}
          />
        </div>

        <div>
          <label className={labelCls}>Admin Notification Chat ID (Optional)</label>
          <input
            type="text"
            value={state.notifyChatId}
            onChange={(e) => setState((s) => ({ ...s, notifyChatId: e.target.value }))}
            placeholder="e.g. -1001234567890"
            className={`${inputCls} font-mono text-xs`}
          />
        </div>

        <div className="sm:col-span-2">
          <label className={labelCls}>Default Form (Optional)</label>
          <select
            value={state.defaultFormId}
            onChange={(e) => setState((s) => ({ ...s, defaultFormId: e.target.value }))}
            className={inputCls}
          >
            <option value="">Show picker of all published forms</option>
            {forms.map((f) => (
              <option key={f._id} value={f._id}>
                {f.title} ({f.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label className={labelCls}>Welcome Message</label>
          <textarea
            rows={2}
            value={state.welcomeMessage}
            onChange={(e) => setState((s) => ({ ...s, welcomeMessage: e.target.value }))}
            className={inputCls}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Cancel Message</label>
            <textarea
              rows={2}
              value={state.cancelMessage}
              onChange={(e) => setState((s) => ({ ...s, cancelMessage: e.target.value }))}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Restart Message</label>
            <textarea
              rows={2}
              value={state.restartMessage}
              onChange={(e) => setState((s) => ({ ...s, restartMessage: e.target.value }))}
              className={inputCls}
            />
          </div>
        </div>
        <div>
          <label className={labelCls}>Fallback Invalid Response Message</label>
          <input
            type="text"
            value={state.fallbackInvalidMessage}
            onChange={(e) => setState((s) => ({ ...s, fallbackInvalidMessage: e.target.value }))}
            className={inputCls}
          />
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
        <input
          type="checkbox"
          checked={state.allowMultipleSubmissions}
          onChange={(e) =>
            setState((s) => ({ ...s, allowMultipleSubmissions: e.target.checked }))
          }
          className="rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
        />
        Allow multiple submissions per user globally
      </label>

      <div className="pt-2 flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FF6A00] hover:bg-[#e55f00] text-white text-xs font-semibold disabled:opacity-50"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          Save Settings
        </button>
      </div>
    </form>
  );
}
