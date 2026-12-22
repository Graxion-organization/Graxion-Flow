import React, { useEffect, useState } from 'react';
import { confirmAction } from '../components/common/ConfirmDialog';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Camera, Plus, Trash2, Loader2, X, CheckCircle, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import { instagramAPI } from '../services/api';
import { InstagramLogo, FacebookLogo } from '../components/common/BrandLogos';
import { launchInstagramLoginPopup, formatTokenExpiryLabel } from '../utils/instagramOAuth';
import toast from 'react-hot-toast';

const connectSchema = z.object({
  igAccountId: z.string().min(5, 'Required'),
  pageId: z.string().min(5, 'Required'),
  pageAccessToken: z.string().min(20, 'Required'),
  igUsername: z.string().optional(),
});

function ConnectForm({ onSuccess, onCancel }) {
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(connectSchema) });

  const onSubmit = async (data) => {
    try {
      const res = await instagramAPI.connect(data);
      toast.success(res.data.message || 'Instagram connected!');
      onSuccess(res.data.data.account);
      reset();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Connection failed');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">Instagram Account ID</label>
          <input {...register('igAccountId')} placeholder="e.g. 178414..." className="w-full px-3 py-2.5 border border-gray-200 dark:border-white/10 dark:bg-white/5 dark:text-white rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-[#FF6A00]" />
          {errors.igAccountId && <p className="text-red-500 text-xs mt-1">{errors.igAccountId.message}</p>}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">Facebook Page ID</label>
          <input {...register('pageId')} placeholder="e.g. 10103..." className="w-full px-3 py-2.5 border border-gray-200 dark:border-white/10 dark:bg-white/5 dark:text-white rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-[#FF6A00]" />
          {errors.pageId && <p className="text-red-500 text-xs mt-1">{errors.pageId.message}</p>}
        </div>
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">Page Access Token</label>
        <input {...register('pageAccessToken')} placeholder="EAA..." className="w-full px-3 py-2.5 border border-gray-200 dark:border-white/10 dark:bg-white/5 dark:text-white rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-[#FF6A00]" />
        {errors.pageAccessToken && <p className="text-red-500 text-xs mt-1">{errors.pageAccessToken.message}</p>}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1.5">Instagram Username (Optional)</label>
        <input {...register('igUsername')} placeholder="@your_business" className="w-full px-3 py-2.5 border border-gray-200 dark:border-white/10 dark:bg-white/5 dark:text-white rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-[#FF6A00]" />
      </div>
      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={isSubmitting} className="flex items-center gap-2 text-white px-6 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-60 transition-colors" style={{ background: '#FF6A00' }}>
          {isSubmitting ? <><Loader2 size={15} className="animate-spin" /> Connecting...</> : 'Connect Account'}
        </button>
        <button type="button" onClick={onCancel} className="px-6 py-2.5 border border-gray-200 dark:border-white/10 rounded-xl text-sm hover:bg-gray-50 dark:hover:bg-white/5 dark:text-slate-200">Cancel</button>
      </div>
    </form>
  );
}

function CommentBotSettings({ account, onUpdate }) {
  const [enabled, setEnabled] = useState(account.commentBotEnabled || false);
  const [prompt, setPrompt] = useState(account.commentBotPrompt || "You are a helpful assistant. Reply to this Instagram comment in a friendly way. Keep it short.");
  const [loading, setLoading] = useState(false);

  const handleSave = async () => {
    setLoading(true);
    try {
      await instagramAPI.updateBotSettings(account._id, { commentBotEnabled: enabled, commentBotPrompt: prompt });
      toast.success('Bot settings updated');
      onUpdate();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-4 pt-4 border-t border-gray-100 dark:border-white/10 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-gray-700 dark:text-slate-200">AI Comment Reply Bot</span>
        <button type="button" onClick={() => setEnabled(!enabled)} className={`w-10 h-5 rounded-full transition-colors relative ${enabled ? 'bg-[#FF6A00]' : 'bg-gray-200 dark:bg-white/15'}`}>
          <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${enabled ? 'left-6' : 'left-1'}`} />
        </button>
      </div>

      {enabled && (
        <div className="space-y-2 animate-fade-in">
          <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider">Custom Bot Prompt</label>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2} className="w-full px-3 py-2 border border-gray-200 dark:border-white/10 dark:bg-white/5 dark:text-white rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-[#FF6A00]" placeholder="How should the bot reply?" />
          <button type="button" onClick={handleSave} disabled={loading} className="w-full text-white py-2 rounded-xl text-[10px] font-bold uppercase tracking-wider disabled:opacity-50" style={{ background: '#FF6A00' }}>
            {loading ? 'Saving...' : 'Save Bot Config'}
          </button>
        </div>
      )}
    </div>
  );
}

export default function InstagramPage() {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [igDirectConnecting, setIgDirectConnecting] = useState(false);
  const [refreshingId, setRefreshingId] = useState(null);
  const [showSuccessSteps, setShowSuccessSteps] = useState(false);
  const [isDark, setIsDark] = useState((localStorage.getItem('app-theme') || 'dark') === 'dark');

  useEffect(() => {
    fetchAccounts();
    import('../utils/scriptLoader').then(({ loadFbSdk }) => loadFbSdk().catch(() => {}));

    const params = new URLSearchParams(window.location.search);
    if (params.get('connected') === 'instagram_login') {
      toast.success('Instagram account connected via Instagram Login!');
      setShowSuccessSteps(true);
      window.history.replaceState({}, '', window.location.pathname);
    }

    const sync = () => setIsDark((localStorage.getItem('app-theme') || 'dark') === 'dark');
    window.addEventListener('app-theme-change', sync);
    return () => window.removeEventListener('app-theme-change', sync);
  }, []);

  const fetchAccounts = async () => {
    try {
      const res = await instagramAPI.getAll();
      setAccounts(res.data.data.accounts);
    } catch {
      toast.error('Failed to load accounts');
    } finally {
      setLoading(false);
    }
  };

  const handleNewAccount = (account) => {
    if (!account) {
      fetchAccounts();
    } else {
      setAccounts((prev) => {
        const exists = prev.find((a) => a._id === account._id);
        return exists ? prev.map((a) => (a._id === account._id ? account : a)) : [account, ...prev];
      });
    }
    setShowAddPanel(false);
    setShowManual(false);
    setShowSuccessSteps(true);
  };

  const launchDirectInstagramLogin = async () => {
    if (igDirectConnecting) return;
    setIgDirectConnecting(true);
    await launchInstagramLoginPopup({
      onSuccess: (payload) => {
        toast.success(payload?.message || 'Connected with Instagram!');
        handleNewAccount(payload?.account);
      },
      onError: (errMsg) => {
        if (errMsg) toast.error(errMsg);
      },
      onFinally: () => {
        setIgDirectConnecting(false);
      },
    });
  };

  const handleRefreshToken = async (accountId) => {
    setRefreshingId(accountId);
    try {
      const res = await instagramAPI.refreshToken(accountId);
      const updated = res.data?.data?.account;
      if (updated) {
        setAccounts((prev) => prev.map((a) => (a._id === updated._id ? updated : a)));
      } else {
        await fetchAccounts();
      }
      toast.success(res.data?.message || 'Instagram token refreshed for 60 days!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Token refresh failed. You may need to reconnect.');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleAutoConnect = async (accessToken) => {
    setAutoConnecting(true);
    try {
      const res = await instagramAPI.autoConnect({ accessToken });
      const missingPermissions = res.data?.data?.missingPermissions || [];
      if (missingPermissions.length > 0) {
        toast.error(
          `Connected, but missing Meta permission(s): ${missingPermissions.join(', ')}. Reconnect and allow all messaging permissions to send Auto-DM private replies.`,
          { duration: 7000 }
        );
      } else {
        toast.success(res.data.message || 'Instagram accounts connected!');
      }
      setAccounts((prev) => {
        const newAccounts = [...prev];
        res.data.data.accounts.forEach((acc) => {
          const index = newAccounts.findIndex((a) => a._id === acc._id);
          if (index !== -1) newAccounts[index] = acc;
          else newAccounts.push(acc);
        });
        return newAccounts;
      });
      setShowAddPanel(false);
      setShowManual(false);
      setShowSuccessSteps(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Auto-connect failed');
    } finally {
      setAutoConnecting(false);
    }
  };

  const launchFacebookLogin = () => {
    if (!window.FB) {
      toast.error('Facebook SDK not loaded. Please wait and try again.');
      return;
    }
    window.FB.login(
      (response) => {
        if (response.authResponse?.accessToken) handleAutoConnect(response.authResponse.accessToken);
        else toast.error('Facebook login cancelled.');
      },
      {
        scope: 'instagram_basic,pages_show_list,instagram_manage_messages,instagram_manage_comments,pages_manage_metadata,pages_read_engagement,pages_messaging,instagram_content_publish,pages_manage_posts',
        auth_type: 'rerequest',
        return_scopes: true,
      }
    );
  };

  const handleDisconnect = async (id) => {
    if (!(await confirmAction('Disconnect this Instagram account?'))) return;
    try {
      await instagramAPI.disconnect(id);
      setAccounts((prev) => prev.filter((a) => a._id !== id));
      toast.success('Disconnected');
    } catch {
      toast.error('Failed to disconnect');
    }
  };

  const isAnyConnecting = autoConnecting || igDirectConnecting;

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">Instagram</h2>
          <p className="text-sm mt-1 text-gray-500 dark:text-slate-400">
            Connect Instagram Professional (Business or Creator) accounts directly or via Facebook Page
          </p>
        </div>
        <button
          onClick={() => setShowAddPanel(!showAddPanel)}
          className="flex items-center gap-2 text-white px-4 py-2.5 rounded-xl text-sm font-semibold shrink-0"
          style={{ background: '#FF6A00' }}
        >
          <Plus size={16} /> Add Account
        </button>
      </div>

      {showAddPanel && (
        <div className="rounded-2xl border p-5 sm:p-6 space-y-5 animate-slide-up bg-white border-gray-100 shadow-sm dark:bg-white/5 dark:border-white/10">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-gray-800 dark:text-slate-100">Connect Instagram Account</h2>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
                Choose direct Instagram Login or connect through a linked Facebook Page
              </p>
            </div>
            <button
              onClick={() => { setShowAddPanel(false); setShowManual(false); }}
              className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10 text-gray-500 dark:text-slate-400"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {/* Direct Instagram Login (No Facebook Page required) */}
            <div className="rounded-2xl border border-pink-200/70 dark:border-pink-500/25 bg-gradient-to-br from-pink-50/60 to-orange-50/40 dark:from-pink-500/10 dark:to-orange-500/5 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 mb-2">
                  <InstagramLogo className="w-7 h-7" />
                  <div>
                    <p className="text-sm font-bold text-gray-900 dark:text-white leading-tight">Instagram Login</p>
                    <p className="text-[11px] font-medium text-pink-600 dark:text-pink-400">No Facebook Page required</p>
                  </div>
                </div>
                <p className="text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
                  Connect Business or Creator accounts directly with Instagram for DMs, comments, AI replies, and publishing.
                </p>
              </div>
              <button
                onClick={launchDirectInstagramLogin}
                disabled={isAnyConnecting}
                className="w-full flex items-center justify-center gap-2 text-white font-semibold py-3 px-4 rounded-xl text-sm transition-all disabled:opacity-70 shadow-sm hover:opacity-95"
                style={{ background: 'linear-gradient(135deg, #F58529 0%, #DD2A7B 55%, #8134AF 100%)' }}
              >
                {igDirectConnecting ? (
                  <><Loader2 size={17} className="animate-spin" /> Waiting for Instagram...</>
                ) : (
                  <><InstagramLogo className="w-4 h-4" /> Connect with Instagram</>
                )}
              </button>
            </div>

            {/* Existing Facebook Pages-based Instagram integration (preserved) */}
            <div className="rounded-2xl border border-gray-200/80 dark:border-white/10 bg-gray-50/60 dark:bg-white/[0.03] p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 mb-2">
                  <FacebookLogo className="w-7 h-7" />
                  <div>
                    <p className="text-sm font-bold text-gray-900 dark:text-white leading-tight">Facebook Page Login</p>
                    <p className="text-[11px] font-medium text-gray-500 dark:text-slate-400">Linked Facebook Page</p>
                  </div>
                </div>
                <p className="text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
                  Connect Instagram Business accounts linked to your Facebook Pages with non-expiring Page access tokens.
                </p>
              </div>
              <button
                onClick={launchFacebookLogin}
                disabled={isAnyConnecting}
                className="w-full flex items-center justify-center gap-2 text-white font-semibold py-3 px-4 rounded-xl text-sm transition-all disabled:opacity-70 shadow-sm hover:opacity-95"
                style={{ background: '#FF6A00' }}
              >
                {autoConnecting ? (
                  <><Loader2 size={17} className="animate-spin" /> Connecting...</>
                ) : (
                  <><Camera size={17} /> Connect via Facebook</>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-gray-200 dark:bg-white/10" />
            <span className="text-xs text-gray-400">or manually</span>
            <div className="flex-1 h-px bg-gray-200 dark:bg-white/10" />
          </div>

          <button onClick={() => setShowManual(!showManual)} className="flex items-center justify-between w-full text-sm text-gray-600 hover:text-gray-800 dark:text-slate-300 dark:hover:text-slate-100">
            <span className="font-medium">Manual setup (Facebook Page token)</span>
            {showManual ? <X size={16} /> : <Plus size={16} />}
          </button>

          {showManual && <ConnectForm onSuccess={handleNewAccount} onCancel={() => setShowManual(false)} />}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40"><div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" /></div>
      ) : accounts.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-8 sm:p-12 text-center bg-white border-gray-300 dark:bg-white/5 dark:border-white/20">
          <div className="mx-auto w-12 h-12 mb-4 flex items-center justify-center">
            <InstagramLogo className="w-12 h-12" />
          </div>
          <h3 className="font-semibold text-gray-700 dark:text-slate-200">No Instagram accounts connected</h3>
          <p className="text-sm mt-1 mb-6 text-gray-400 dark:text-slate-400 max-w-md mx-auto">
            Connect directly with Instagram (no Facebook Page needed) or link through your Facebook Page to automate DMs, comments, and publishing.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={launchDirectInstagramLogin}
              disabled={isAnyConnecting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 text-white px-5 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-70 shadow-sm hover:opacity-95"
              style={{ background: 'linear-gradient(135deg, #F58529 0%, #DD2A7B 55%, #8134AF 100%)' }}
            >
              {igDirectConnecting ? <><Loader2 size={16} className="animate-spin" /> Waiting for Instagram...</> : <><InstagramLogo className="w-4 h-4" /> Connect with Instagram</>}
            </button>
            <button
              onClick={launchFacebookLogin}
              disabled={isAnyConnecting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 text-white px-5 py-2.5 rounded-xl text-sm font-semibold transition-all disabled:opacity-70"
              style={{ background: '#FF6A00' }}
            >
              {autoConnecting ? <><Loader2 size={16} className="animate-spin" /> Connecting...</> : <><Camera size={16} /> Connect via Facebook</>}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {accounts.map((acc) => {
            const isIgLogin = acc.authMethod === 'instagram_login';
            const expiryInfo = isIgLogin ? formatTokenExpiryLabel(acc.tokenExpiry) : null;
            const isError = acc.status === 'error' || expiryInfo?.state === 'expired';

            return (
              <div key={acc._id} className="rounded-2xl border p-5 transition-shadow bg-white border-gray-100 shadow-sm hover:shadow-md dark:bg-white/5 dark:border-white/10 dark:hover:bg-white/10">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {acc.profilePictureUrl ? (
                      <img
                        src={acc.profilePictureUrl}
                        alt={acc.igUsername || 'Instagram'}
                        className="w-12 h-12 rounded-2xl object-cover shrink-0 border border-gray-200 dark:border-white/10"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: '#FF6A0022' }}>
                        <InstagramLogo className="w-7 h-7" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-gray-900 dark:text-slate-100 truncate">
                          {acc.igUsername ? `@${acc.igUsername.replace(/^@/, '')}` : 'Instagram Account'}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                            isIgLogin
                              ? 'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-500/15 dark:text-pink-300 dark:border-pink-500/30'
                              : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                          }`}
                        >
                          {isIgLogin ? 'Instagram Login' : 'Facebook Page'}
                        </span>
                        {acc.accountType && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-slate-300">
                            {acc.accountType === 'MEDIA_CREATOR' ? 'Creator' : 'Business'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5 truncate">
                        ID: {acc.igAccountId}
                        {acc.pageName ? ` · Page: ${acc.pageName}` : ''}
                      </p>

                      {isIgLogin && (
                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                          {expiryInfo && (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                expiryInfo.state === 'expired'
                                  ? 'text-red-600 dark:text-red-400'
                                  : expiryInfo.state === 'warning'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {isError ? <AlertTriangle size={12} /> : <ShieldCheck size={12} />}
                              {expiryInfo.text}
                            </span>
                          )}
                          {acc.errorMessage && (
                            <span className="text-[11px] text-red-500">{acc.errorMessage}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-start shrink-0">
                    {isIgLogin && (
                      <button
                        onClick={() => (isError ? launchDirectInstagramLogin() : handleRefreshToken(acc._id))}
                        disabled={refreshingId === acc._id || igDirectConnecting}
                        title={isError ? 'Reconnect with Instagram' : 'Refresh 60-day access token'}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-white/10 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-60 transition-colors"
                      >
                        <RefreshCw size={13} className={refreshingId === acc._id ? 'animate-spin' : ''} />
                        <span>{isError ? 'Reconnect' : 'Refresh'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => handleDisconnect(acc._id)}
                      title="Disconnect"
                      className="p-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <CommentBotSettings account={acc} onUpdate={fetchAccounts} />
              </div>
            );
          })}
        </div>
      )}

      {/* Success Steps Modal */}
      {showSuccessSteps && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className={`w-full max-w-lg rounded-2xl p-6 md:p-8 shadow-2xl relative overflow-hidden ${isDark ? 'bg-slate-900 border border-slate-800' : 'bg-white'}`}>
            {/* Header */}
            <div className="text-center mb-6">
              <div className="mx-auto w-16 h-16 bg-emerald-100 dark:bg-emerald-500/20 rounded-full flex items-center justify-center mb-4">
                <CheckCircle className="w-8 h-8 text-emerald-500" />
              </div>
              <h2 className={`text-2xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>Connection Complete!</h2>
              <p className={`mt-2 ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
                Your Instagram profile is successfully connected. Please complete the final step below so the bot can read messages.
              </p>
            </div>

            {/* Instruction Steps */}
            <div className={`p-4 rounded-xl mb-6 ${isDark ? 'bg-slate-800/50 border border-slate-700/50' : 'bg-gray-50 border border-gray-100'}`}>
              <h3 className={`font-semibold mb-3 ${isDark ? 'text-slate-200' : 'text-gray-800'}`}>Required Action (1 Minute)</h3>
              <ol className={`space-y-3 text-sm list-decimal list-inside ${isDark ? 'text-slate-300' : 'text-gray-600'}`}>
                <li>Open the <strong>Instagram app</strong> on your phone.</li>
                <li>Go to your <strong>Profile page</strong> and tap the <strong>3 lines menu</strong> (top right).</li>
                <li>Scroll down and tap <strong>Messages and story replies</strong>.</li>
                <li>Tap <strong>Message controls</strong>.</li>
                <li>Under "Connected tools", turn ON <strong>Allow access to messages</strong> (Select <strong>Everyone</strong>).</li>
              </ol>
            </div>

            {/* Action */}
            <button
              onClick={() => setShowSuccessSteps(false)}
              className="w-full py-3.5 rounded-xl text-white font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
              style={{ background: '#FF6A00' }}
            >
              <CheckCircle size={18} />
              I have turned it ON - OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
