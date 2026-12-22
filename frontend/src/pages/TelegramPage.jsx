import React, { useEffect, useState } from 'react';
import { confirmAction } from '../components/common/ConfirmDialog';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MessageCircle, Plus, Trash2, Loader2, X, Zap } from 'lucide-react';
import { telegramAPI } from '../services/api';
import toast from 'react-hot-toast';

const connectSchema = z.object({
  botToken: z.string().min(10, 'Required'),
});

function ConnectForm({ onSuccess, onCancel }) {
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(connectSchema) });

  const onSubmit = async (data) => {
    try {
      const res = await telegramAPI.connect(data);
      toast.success(res.data.message || 'Bot connected!');
      onSuccess(res.data.data.account);
      reset();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Connection failed');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1.5">Telegram Bot Token</label>
        <input
          {...register('botToken')}
          placeholder="1234567890:AAH_XXXXXXXXXXXXXXX"
          className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-[#FF6A00]"
        />
        {errors.botToken && <p className="text-red-500 text-xs mt-1">{errors.botToken.message}</p>}
      </div>
      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={isSubmitting} className="flex items-center gap-2 text-white px-6 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-60 transition-colors" style={{ background: '#FF6A00' }}>
          {isSubmitting ? <><Loader2 size={15} className="animate-spin" /> Connecting...</> : 'Connect Bot'}
        </button>
        <button type="button" onClick={onCancel} className="px-6 py-2.5 border border-gray-200 rounded-xl text-sm hover:bg-gray-50">Cancel</button>
      </div>
    </form>
  );
}

export default function TelegramPage() {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [webhookStatuses, setWebhookStatuses] = useState({});
  const [checkingId, setCheckingId] = useState(null);
  const [syncingId, setSyncingId] = useState(null);

  useEffect(() => {
    fetchAccounts();
  }, []);

  const fetchAccounts = async () => {
    try {
      const res = await telegramAPI.getAll();
      setAccounts(Array.isArray(res.data?.data?.accounts) ? res.data.data.accounts : []);
    } catch {
      toast.error('Failed to load accounts');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckWebhook = async (id) => {
    setCheckingId(id);
    try {
      const res = await telegramAPI.getWebhookStatus(id);
      const data = res.data?.data || null;
      setWebhookStatuses((prev) => ({ ...prev, [id]: data }));
      if (data?.lastErrorMessage) {
        toast.error(`Telegram reports: ${data.lastErrorMessage}`);
      } else if (data && !data.matches) {
        toast.error('Webhook URL mismatch. Click Sync Webhook to fix.');
      } else {
        toast.success('Webhook is active and matched.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not fetch webhook status');
    } finally {
      setCheckingId(null);
    }
  };

  const handleSyncWebhook = async (id) => {
    setSyncingId(id);
    try {
      const res = await telegramAPI.syncWebhook(id);
      const data = res.data?.data || null;
      setWebhookStatuses((prev) => ({ ...prev, [id]: data }));
      toast.success('Webhook synced with Telegram!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to sync webhook');
    } finally {
      setSyncingId(null);
    }
  };

  const handleNewAccount = (account) => {
    setAccounts((prev) => {
      const exists = prev.find((a) => a._id === account._id);
      return exists ? prev.map((a) => (a._id === account._id ? account : a)) : [...prev, account];
    });
    setShowAddPanel(false);
  };

  const handleDisconnect = async (id) => {
    if (!(await confirmAction('Disconnect this bot?'))) return;
    try {
      await telegramAPI.disconnect(id);
      setAccounts((prev) => prev.filter((a) => a._id !== id));
      toast.success('Disconnected');
    } catch {
      toast.error('Failed to disconnect');
    }
  };

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">Telegram Bots</h2>
          <p className="text-sm mt-1 text-gray-500 dark:text-slate-400">Connect your Telegram bots to AI agents</p>
        </div>
        <button onClick={() => setShowAddPanel(!showAddPanel)} className="flex items-center gap-2 text-white px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors" style={{ background: '#FF6A00' }}>
          <Plus size={16} /> Add Bot
        </button>
      </div>

      {showAddPanel && (
        <div className="rounded-2xl border p-6 space-y-5 animate-slide-up bg-white border-gray-100 shadow-sm dark:bg-white/5 dark:border-white/10">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-800 dark:text-slate-100">Connect Telegram Bot</h2>
            <button onClick={() => setShowAddPanel(false)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10"><X size={16} /></button>
          </div>

          <div className="rounded-xl p-4 text-sm border bg-blue-50 border-blue-100 text-blue-800 dark:bg-sky-500/10 dark:border-sky-500/30 dark:text-sky-200">
            <h4 className="font-semibold mb-2">How to get a Token:</h4>
            <ol className="list-decimal list-inside space-y-1 text-xs">
              <li>Open Telegram and search for <strong>@BotFather</strong></li>
              <li>Send <code className="bg-blue-100 px-1 rounded">/newbot</code> and follow the instructions</li>
              <li>Copy the HTTP API Token provided and paste it below</li>
            </ol>
          </div>

          <ConnectForm onSuccess={handleNewAccount} onCancel={() => setShowAddPanel(false)} />
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40"><div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" /></div>
      ) : accounts.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-14 text-center bg-white border-gray-300 dark:bg-white/5 dark:border-white/20">
          <MessageCircle size={48} className="mx-auto mb-4 text-gray-300 dark:text-slate-500" />
          <h3 className="font-semibold text-gray-700 dark:text-slate-200">No bots connected</h3>
          <p className="text-sm mt-1 mb-4 text-gray-400 dark:text-slate-400">Connect your first Telegram bot.</p>
          <button onClick={() => setShowAddPanel(true)} className="inline-flex items-center gap-2 text-white px-5 py-2.5 rounded-xl text-sm font-semibold" style={{ background: '#FF6A00' }}>
            <Zap size={15} /> Connect Bot
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {accounts.map((acc) => {
            const wh = webhookStatuses[acc._id];
            const isChecking = checkingId === acc._id;
            const isSyncing = syncingId === acc._id;
            return (
              <div key={acc._id} className="rounded-2xl border p-5 transition-shadow bg-white border-gray-100 shadow-sm hover:shadow-md dark:bg-white/5 dark:border-white/10 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: '#FF6A0022' }}>
                      <MessageCircle size={22} style={{ color: '#FF6A00' }} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-slate-100 truncate">{acc.botName || 'Telegram Bot'}</p>
                      <p className="text-sm text-gray-500 dark:text-slate-300 truncate">@{acc.botUsername}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCheckWebhook(acc._id)}
                      disabled={isChecking || isSyncing}
                      className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-white/10 text-xs font-medium text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-50"
                    >
                      {isChecking ? 'Checking...' : 'Check Webhook'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSyncWebhook(acc._id)}
                      disabled={isSyncing || isChecking}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-[#FF6A00] hover:bg-[#e55f00] disabled:opacity-50"
                    >
                      {isSyncing ? 'Syncing...' : 'Sync Webhook'}
                    </button>
                    <button onClick={() => handleDisconnect(acc._id)} title="Disconnect" className="p-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                {wh && (
                  <div className="pt-3 border-t border-gray-100 dark:border-white/10 text-xs space-y-1.5 text-gray-600 dark:text-slate-300">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={wh.matches && !wh.lastErrorMessage ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-semibold'}>
                        {wh.matches ? 'Webhook URL Matched' : wh.registeredUrl ? 'Webhook URL Mismatch' : 'Webhook Not Set'}
                      </span>
                      <span>·</span>
                      <span className="tabular-nums">Pending updates: {wh.pendingUpdateCount ?? 0}</span>
                      <span>·</span>
                      <span>Callback buttons: {wh.hasRequiredUpdates ? 'Enabled' : 'Missing'}</span>
                    </div>
                    <p className="font-mono text-[11px] break-all text-gray-500 dark:text-slate-400">
                      Registered: {wh.registeredUrl || 'none'}
                    </p>
                    {!wh.matches && (
                      <p className="font-mono text-[11px] break-all text-gray-500 dark:text-slate-400">
                        Expected: {wh.expectedUrl}
                      </p>
                    )}
                    {wh.lastErrorMessage && (
                      <p className="text-rose-600 dark:text-rose-400 font-medium">
                        Last Telegram Error: {wh.lastErrorMessage}
                      </p>
                    )}
                    {wh.diagnostics && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-[11px] text-gray-500 dark:text-slate-400">
                        <span className="tabular-nums">
                          Received (24h): {wh.diagnostics.receivedLast24h ?? 0}
                        </span>
                        {wh.diagnostics.lastReceivedAt && (
                          <>
                            <span>·</span>
                            <span>
                              Last received: {new Date(wh.diagnostics.lastReceivedAt).toLocaleString()}
                              {wh.diagnostics.lastStatus ? ` (${wh.diagnostics.lastStatus})` : ''}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                    {wh.diagnostics?.lastProcessingError && (
                      <p className="text-rose-600 dark:text-rose-400 text-[11px]">
                        Last Backend Error: {wh.diagnostics.lastProcessingError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
