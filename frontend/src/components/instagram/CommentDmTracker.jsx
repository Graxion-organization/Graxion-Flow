import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Search,
  Send,
  Play,
  Pause,
  Pencil,
  Trash2,
  Plus,
  Filter,
  Loader2,
  MessageSquare,
  ListChecks,
  X,
  AlertTriangle,
  Zap,
  Copy,
  Sparkles,
  Check
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import { getSocket } from '../../utils/socket';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'success', label: 'Success' },
  { id: 'failed', label: 'Failed' },
  { id: 'not_started', label: 'Not Started' },
];

const formatDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const renderDmStatusBadge = (status) => {
  if (status === 'success') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Success
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
        <XCircle className="w-3.5 h-3.5" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
      <Clock className="w-3.5 h-3.5" />
      Not Started
    </span>
  );
};

const renderReplyStatusBadge = (status) => {
  if (status === 'success') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
        Sent
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400">
      Not Started
    </span>
  );
};

export default function CommentDmTracker({
  selectedAccount,
  mediaItems = [],
  onConfigurePost,
  onConfigureDefaultRule,
  onAutomationsChanged,
  refreshNonce = 0,
}) {
  const [automations, setAutomations] = useState([]);
  const [loadingAutomations, setLoadingAutomations] = useState(false);

  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState({ total: 0, success: 0, failed: 0, notStarted: 0 });
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedMediaFilter, setSelectedMediaFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [togglingId, setTogglingId] = useState(null);
  const [startingAll, setStartingAll] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [retryingLogId, setRetryingLogId] = useState(null);
  const [pickerMediaId, setPickerMediaId] = useState('');
  const [applySourceAuto, setApplySourceAuto] = useState(null);
  const [applySelectedIds, setApplySelectedIds] = useState([]);
  const [applySearch, setApplySearch] = useState('');
  const [applyReelsOnly, setApplyReelsOnly] = useState(true);
  const [applyOverwrite, setApplyOverwrite] = useState(false);
  const [applyingBulk, setApplyingBulk] = useState(false);

  const accountId = selectedAccount?._id || '';
  const accountIdRef = useRef(accountId);
  useEffect(() => {
    accountIdRef.current = accountId;
  }, [accountId]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const safeMediaItems = useMemo(
    () => (Array.isArray(mediaItems) ? mediaItems : []),
    [mediaItems]
  );

  const mediaMap = useMemo(() => {
    const map = new Map();
    safeMediaItems.forEach((m) => {
      if (m?.id !== undefined && m?.id !== null) map.set(String(m.id), m);
    });
    return map;
  }, [safeMediaItems]);

  const FUTURE_REELS_MEDIA_ID = '__future_reels__';

  const defaultFutureRule = useMemo(
    () => automations.find((a) => a?.scope === 'future_reels' || String(a?.mediaId) === FUTURE_REELS_MEDIA_ID) || null,
    [automations]
  );

  const postAutomations = useMemo(
    () => automations.filter((a) => a?.scope !== 'future_reels' && String(a?.mediaId) !== FUTURE_REELS_MEDIA_ID),
    [automations]
  );

  const configuredMediaIds = useMemo(
    () => new Set(postAutomations.filter((a) => a?.mediaId !== undefined && a?.mediaId !== null).map((a) => String(a.mediaId))),
    [postAutomations]
  );

  const unconfiguredMedia = useMemo(
    () => safeMediaItems.filter((m) => m && !configuredMediaIds.has(String(m.id))),
    [safeMediaItems, configuredMediaIds]
  );

  const fetchAutomations = useCallback(async (silent = false) => {
    if (!accountId) return;
    if (!silent) setLoadingAutomations(true);
    try {
      const res = await api.get('/post-automations', {
        params: { platform: 'instagram', accountId },
      });
      const list = Array.isArray(res.data?.data?.automations) ? res.data.data.automations : [];
      setAutomations(list);
      if (onAutomationsChanged) onAutomationsChanged(list);
    } catch (err) {
      if (!silent) toast.error('Failed to load Comment-to-DM post list');
    } finally {
      if (!silent) setLoadingAutomations(false);
    }
  }, [accountId, onAutomationsChanged]);

  const fetchLogs = useCallback(async (silent = false) => {
    if (!accountId) return;
    if (!silent) setLoadingLogs(true);
    try {
      const params = {
        accountId,
        status: statusFilter,
        limit: 150,
      };
      if (selectedMediaFilter) params.mediaId = selectedMediaFilter;
      if (debouncedSearch) params.search = debouncedSearch;

      const res = await api.get('/post-automations/logs', { params });
      setLogs(Array.isArray(res.data?.data?.logs) ? res.data.data.logs : []);
      setSummary(res.data?.data?.summary || { total: 0, success: 0, failed: 0, notStarted: 0 });
    } catch (err) {
      if (!silent) toast.error('Failed to load Comment-to-DM delivery logs');
    } finally {
      if (!silent) setLoadingLogs(false);
    }
  }, [accountId, statusFilter, selectedMediaFilter, debouncedSearch]);

  useEffect(() => {
    setSelectedMediaFilter('');
    setStatusFilter('all');
    setSearchInput('');
    setPickerMediaId('');
  }, [accountId]);

  useEffect(() => {
    fetchAutomations();
  }, [fetchAutomations, refreshNonce]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs, refreshNonce]);

  // Live Socket.IO updates + 15s silent safety refresh while viewing this tab
  useEffect(() => {
    const socket = getSocket();
    const handleCommentDmUpdated = (payload) => {
      if (!payload || String(payload.accountId) !== String(accountIdRef.current)) return;
      fetchAutomations(true);
      fetchLogs(true);
    };
    socket?.on('comment_dm_updated', handleCommentDmUpdated);

    const interval = setInterval(() => {
      if (!accountIdRef.current) return;
      fetchAutomations(true);
      fetchLogs(true);
    }, 15000);

    return () => {
      socket?.off('comment_dm_updated', handleCommentDmUpdated);
      clearInterval(interval);
    };
  }, [fetchAutomations, fetchLogs]);

  const handleStartAllAndSync = async () => {
    if (!accountId) return;
    setStartingAll(true);
    try {
      const res = await api.post('/post-automations/start-all', { accountId });
      const data = res.data?.data || {};
      const parts = [];
      if (data.activatedCount > 0) parts.push(`${data.activatedCount} post started`);
      if (data.sent > 0) parts.push(`${data.sent} DM sent`);
      if (data.failed > 0) parts.push(`${data.failed} failed`);
      toast.success(
        parts.length > 0
          ? `Comment-to-DM live! (${parts.join(', ')})`
          : 'All Comment-to-DM automations are Active & synced!'
      );
      fetchAutomations(true);
      fetchLogs(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to start & sync Comment-to-DM');
    } finally {
      setStartingAll(false);
    }
  };

  const handleToggleAutomation = async (auto) => {
    setTogglingId(auto._id);
    try {
      const nextActive = !auto.isActive;
      const res = await api.patch(`/post-automations/${auto._id}/toggle`, { isActive: nextActive });
      const sync = res.data?.sync;
      if (nextActive) {
        toast.success(
          sync?.sent > 0
            ? `Started! ${sync.sent} pending comment(s) replied immediately.`
            : 'Comment-to-DM started — ab har naye comment par instant reply jayega!'
        );
      } else {
        toast.success('Comment-to-DM paused (Not Started)');
      }
      fetchAutomations(true);
      fetchLogs(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update automation status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteAutomation = async (autoId) => {
    setDeletingId(autoId);
    try {
      await api.delete(`/post-automations/${autoId}`);
      toast.success('Post removed from Comment-to-DM list');
      setConfirmDeleteId(null);
      if (selectedMediaFilter && automations.find((a) => a._id === autoId)?.mediaId === selectedMediaFilter) {
        setSelectedMediaFilter('');
      }
      fetchAutomations(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete automation');
    } finally {
      setDeletingId(null);
    }
  };

  const handleRetryLog = async (logItem) => {
    setRetryingLogId(logItem._id);
    try {
      const res = await api.post(`/post-automations/logs/${logItem._id}/retry`);
      const updated = res.data?.data?.log;
      if (updated?.dmStatus === 'success') {
        toast.success(`DM sent to @${logItem.commenterUsername || 'user'}!`);
      } else {
        toast.error(updated?.reason || 'Retry failed');
      }
      fetchLogs(true);
      fetchAutomations(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send DM');
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleQuickAddPost = () => {
    if (!pickerMediaId) {
      toast.error('Please select a post first');
      return;
    }
    const media = mediaMap.get(String(pickerMediaId));
    if (media && onConfigurePost) {
      onConfigurePost(media);
      setPickerMediaId('');
    }
  };

  const handleEditAutomation = (auto) => {
    const isFutureDefault = auto.scope === 'future_reels' || String(auto.mediaId) === FUTURE_REELS_MEDIA_ID;
    if (isFutureDefault && onConfigureDefaultRule) {
      onConfigureDefaultRule(auto);
      return;
    }
    const matchedMedia = mediaMap.get(String(auto.mediaId));
    const mediaPayload = matchedMedia || {
      id: auto.mediaId,
      caption: auto.mediaCaption || '',
      thumbnail_url: auto.mediaThumbnail || '',
      media_type: auto.mediaType || 'POST',
    };
    if (onConfigurePost) onConfigurePost(mediaPayload);
  };

  const openApplyModal = (auto) => {
    setApplySourceAuto(auto);
    setApplySelectedIds([]);
    setApplySearch('');
    setApplyReelsOnly(true);
    setApplyOverwrite(false);
  };

  const applyCandidates = useMemo(() => {
    if (!applySourceAuto) return [];
    const q = applySearch.trim().toLowerCase();
    return safeMediaItems.filter((m) => {
      if (!m?.id) return false;
      if (String(m.id) === String(applySourceAuto.mediaId)) return false;
      const productType = String(m.media_product_type || '').toUpperCase();
      const mediaType = String(m.media_type || '').toUpperCase();
      if (applyReelsOnly && !(productType === 'REELS' || mediaType === 'VIDEO')) return false;
      if (q) {
        const cap = String(m.caption || '').toLowerCase();
        if (!cap.includes(q) && !String(m.id).toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [applySourceAuto, safeMediaItems, applySearch, applyReelsOnly]);

  const toggleApplyMediaId = (mediaId) => {
    const key = String(mediaId);
    setApplySelectedIds((prev) =>
      prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]
    );
  };

  const handleConfirmApplyToReels = async () => {
    if (!applySourceAuto || applySelectedIds.length === 0) return;
    setApplyingBulk(true);
    try {
      const selectedMediaPayload = applySelectedIds
        .map((id) => mediaMap.get(String(id)))
        .filter(Boolean)
        .map((m) => ({
          id: m.id,
          caption: m.caption || '',
          thumbnail_url: m.thumbnail_url || m.media_url || '',
          media_type: m.media_product_type || m.media_type || 'POST',
        }));

      const res = await api.post(`/post-automations/${applySourceAuto._id}/apply-to-media`, {
        mediaItems: selectedMediaPayload,
        overwriteExisting: applyOverwrite,
      });
      const statsRes = res.data?.data || {};
      const parts = [];
      if (statsRes.appliedCount > 0) parts.push(`${statsRes.appliedCount} applied`);
      if (statsRes.updatedCount > 0) parts.push(`${statsRes.updatedCount} updated`);
      if (statsRes.skippedCount > 0) parts.push(`${statsRes.skippedCount} skipped`);
      toast.success(parts.length > 0 ? `Rule copied (${parts.join(', ')})` : 'No changes made');
      setApplySourceAuto(null);
      setApplySelectedIds([]);
      fetchAutomations(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to apply rule to selected reels');
    } finally {
      setApplyingBulk(false);
    }
  };

  const activePostsCount = postAutomations.filter((a) => a.isActive).length;
  const pausedPostsCount = postAutomations.length - activePostsCount;

  const selectedFilterPost = useMemo(() => {
    if (!selectedMediaFilter) return null;
    const auto = automations.find((a) => String(a.mediaId) === String(selectedMediaFilter));
    const media = mediaMap.get(String(selectedMediaFilter));
    return {
      caption: media?.caption || auto?.mediaCaption || `Post ${selectedMediaFilter}`,
      thumb: media?.thumbnail_url || media?.media_url || auto?.mediaThumbnail || '',
    };
  }, [selectedMediaFilter, automations, mediaMap]);

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar p-4 lg:p-6 space-y-6 bg-slate-50/40 dark:bg-[#0b101e]">
      {/* TOP KPI SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
        <div className="bg-white dark:bg-[#111827] rounded-2xl p-4 border border-slate-200 dark:border-white/10 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Configured Posts
            </span>
            <ListChecks className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">{postAutomations.length}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium">
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">{activePostsCount} Active</span>
            {' · '}
            <span className="text-amber-600 dark:text-amber-400 font-bold">{pausedPostsCount} Not Started</span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] rounded-2xl p-4 border border-emerald-200/80 dark:border-emerald-500/20 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              DM Success
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{summary.success}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            DMs delivered successfully
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] rounded-2xl p-4 border border-rose-200/80 dark:border-rose-500/20 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              DM Failed
            </span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400">{summary.failed}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Failed — click Retry below
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] rounded-2xl p-4 border border-amber-200/80 dark:border-amber-500/20 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Not Started
            </span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400">{summary.notStarted}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Paused / keyword skipped
          </div>
        </div>
      </div>

      {/* SECTION 1: CONFIGURED POSTS LIST */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-white/10 shadow-sm overflow-hidden">
        <div className="p-4 lg:p-5 border-b border-slate-200 dark:border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm lg:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-indigo-500" />
              Posts Configured for Comment-to-DM
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Posts jinpar Comment-to-DM setup hai — active status, trigger aur per-post delivery stats yaha dikhenge.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onConfigureDefaultRule && (
              <button
                onClick={() => onConfigureDefaultRule(defaultFutureRule)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-sm border ${
                  defaultFutureRule?.isActive
                    ? 'bg-orange-50 text-[#FF6A00] border-orange-200 hover:bg-orange-100 dark:bg-orange-500/15 dark:border-orange-500/30 dark:hover:bg-orange-500/25'
                    : 'bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-white border-transparent'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {defaultFutureRule ? 'Edit Next Reels Rule' : 'Set Next Reels Auto-DM'}
              </button>
            )}

            {postAutomations.length > 0 && (
              <button
                onClick={handleStartAllAndSync}
                disabled={startingAll}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white transition-all shadow-sm disabled:opacity-50 ${
                  pausedPostsCount > 0 || summary.notStarted > 0
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {startingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap className="w-3.5 h-3.5" />
                )}
                {pausedPostsCount > 0 || summary.notStarted > 0
                  ? 'Start All & Reply Now'
                  : 'Sync & Reply Now'}
              </button>
            )}

            {unconfiguredMedia.length > 0 && (
              <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-black/30 p-1 rounded-xl border border-slate-200 dark:border-white/10">
                <select
                  value={pickerMediaId}
                  onChange={(e) => setPickerMediaId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-200 px-2 py-1.5 outline-none max-w-[180px] sm:max-w-[220px]"
                >
                  <option value="" className="text-slate-800 dark:bg-[#0f172a] dark:text-gray-200">
                    Select a post to add...
                  </option>
                  {unconfiguredMedia.map((m) => (
                    <option
                      key={m.id}
                      value={m.id}
                      className="text-slate-800 dark:bg-[#0f172a] dark:text-gray-200"
                    >
                      {(m.caption || `Post ${m.id}`).slice(0, 48)}
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleQuickAddPost}
                  disabled={!pickerMediaId}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Setup
                </button>
              </div>
            )}

            <button
              onClick={() => {
                fetchAutomations();
                fetchLogs();
              }}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition-colors"
              title="Refresh list"
            >
              <RefreshCw className={`w-4 h-4 ${loadingAutomations || loadingLogs ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loadingAutomations && automations.length === 0 ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
          </div>
        ) : automations.length === 0 ? (
          <div className="p-8 text-center">
            <MessageSquare className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              Abhi koi post Comment-to-DM ke liye configured nahi hai
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Upar dropdown se koi post select karke Setup karein, ya Posts Inbox me kisi post par Auto-DM set karein.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {automations.map((auto) => {
              const isFutureDefault = auto.scope === 'future_reels' || String(auto.mediaId) === FUTURE_REELS_MEDIA_ID;
              const liveMedia = isFutureDefault ? null : mediaMap.get(String(auto.mediaId));
              const thumb = isFutureDefault ? '' : (liveMedia?.thumbnail_url || liveMedia?.media_url || auto.mediaThumbnail || '');
              const caption = isFutureDefault
                ? (auto.ruleName || 'Auto-Apply to Next Reels')
                : (auto.ruleName || liveMedia?.caption || auto.mediaCaption || `Post ID: ${auto.mediaId}`);
              const mediaType = isFutureDefault
                ? (auto.applyToMediaTypes === 'ALL' ? 'ALL' : 'REELS')
                : (liveMedia?.media_type || auto.mediaType || 'POST');
              const isSelectedFilter = !isFutureDefault && String(selectedMediaFilter) === String(auto.mediaId);
              const stats = auto.stats || { total: 0, success: 0, failed: 0, notStarted: 0 };

              return (
                <div
                  key={auto._id}
                  className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                    isFutureDefault
                      ? 'bg-orange-50/40 dark:bg-orange-500/[0.06] border-l-4 border-[#FF6A00]'
                      : isSelectedFilter
                      ? 'bg-indigo-50/60 dark:bg-indigo-500/10'
                      : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.02]'
                  }`}
                >
                  {/* Left: Post preview & rule */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {isFutureDefault ? (
                      <div className="w-14 h-14 rounded-xl bg-gradient-to-tr from-[#FF6A00] to-pink-500 flex items-center justify-center shrink-0 text-white shadow-sm">
                        <Sparkles className="w-6 h-6" />
                      </div>
                    ) : thumb ? (
                      <img
                        src={thumb}
                        alt="Post"
                        className="w-14 h-14 rounded-xl object-cover shrink-0 bg-slate-200 dark:bg-black/40 border border-slate-200 dark:border-white/10"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0 text-slate-400 text-[10px] font-bold">
                        {mediaType}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        {isFutureDefault && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-[#FF6A00] border border-orange-200 dark:bg-orange-500/20 dark:border-orange-500/30">
                            Default · {auto.applyToMediaTypes === 'ALL' ? 'All New Posts' : 'Next Reels Only'}
                          </span>
                        )}

                        {!isFutureDefault && auto.sourceTemplateId && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              auto.isCustomized
                                ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
                            }`}
                          >
                            {auto.isCustomized ? 'Custom Override' : 'Linked Rule'}
                          </span>
                        )}

                        {auto.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            Not Started (Paused)
                          </span>
                        )}

                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300">
                          {auto.triggerType === 'KEYWORD'
                            ? `Keywords: ${(Array.isArray(auto.keywords) ? auto.keywords.join(', ') : String(auto.keywords || '')) || 'None'}`
                            : 'All Comments'}
                        </span>
                      </div>

                      <p className="text-sm font-bold text-slate-800 dark:text-slate-100 line-clamp-1">
                        {caption}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">DM:</span> {auto.dmMessage}
                        {Array.isArray(auto.buttons) && auto.buttons.length > 0 && (
                          <span className="text-slate-400 dark:text-slate-500">
                            {' · '}
                            <span className="tabular-nums">{auto.buttons.length}</span> {auto.buttons.length === 1 ? 'button' : 'buttons'}
                            {auto.totalButtonClicks > 0 ? ` · ${auto.totalButtonClicks} clicks` : ''}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Middle: Per-post stats or template linked stats */}
                  {isFutureDefault ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                        Linked: {auto.linkedCount || 0}
                      </span>
                      {(auto.customizedCount || 0) > 0 && (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-300">
                          Custom: {auto.customizedCount}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                        Success: {stats.success}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                        Failed: {stats.failed}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                        Not Started: {stats.notStarted}
                      </span>
                    </div>
                  )}

                  {/* Right: Actions */}
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <button
                      onClick={() => handleToggleAutomation(auto)}
                      disabled={togglingId === auto._id}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                        auto.isActive
                          ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      }`}
                    >
                      {togglingId === auto._id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : auto.isActive ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      {auto.isActive ? 'Pause' : 'Start'}
                    </button>

                    <button
                      onClick={() => openApplyModal(auto)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-200 transition-colors"
                      title="Copy/apply this automation to other reels or posts"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Apply
                    </button>

                    {!isFutureDefault && (
                      <button
                        onClick={() => setSelectedMediaFilter(isSelectedFilter ? '' : auto.mediaId)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          isSelectedFilter
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-200'
                        }`}
                        title="Filter delivery logs for this post"
                      >
                        <Filter className="w-3.5 h-3.5" />
                        Logs
                      </button>
                    )}

                    <button
                      onClick={() => handleEditAutomation(auto)}
                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-300 transition-colors"
                      title={isFutureDefault ? 'Edit Next Reels Default Rule' : 'Edit Comment-to-DM Flow (customize this post)'}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === auto._id ? (
                      <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-500/15 px-2 py-1 rounded-xl border border-rose-200 dark:border-rose-500/30">
                        <button
                          onClick={() => handleDeleteAutomation(auto._id)}
                          disabled={deletingId === auto._id}
                          className="text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:underline px-1"
                        >
                          {deletingId === auto._id ? '...' : 'Confirm'}
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[11px] font-bold text-slate-500 hover:text-slate-700 px-1"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(auto._id)}
                        className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-400 transition-colors"
                        title="Remove automation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SECTION 2: COMMENT-TO-DM DELIVERY STATUS LIST */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200 dark:border-white/10 shadow-sm overflow-hidden">
        <div className="p-4 lg:p-5 border-b border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm lg:text-base font-extrabold text-slate-900 dark:text-white">
                Comment-to-DM Delivery Status
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Har comment par DM Success hua, Failed hua ya Start nahi hua — live status aur reason ke saath.
              </p>
            </div>

            {selectedFilterPost && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-xs font-bold text-indigo-700 dark:text-indigo-300 max-w-full">
                <Filter className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[200px]">{selectedFilterPost.caption}</span>
                <button
                  onClick={() => setSelectedMediaFilter('')}
                  className="p-0.5 rounded hover:bg-indigo-200/60 dark:hover:bg-indigo-500/30"
                  title="Clear post filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Status Filter Tabs */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {STATUS_TABS.map((tab) => {
                const count =
                  tab.id === 'all'
                    ? summary.total
                    : tab.id === 'success'
                    ? summary.success
                    : tab.id === 'failed'
                    ? summary.failed
                    : summary.notStarted;
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                        active
                          ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
                          : 'bg-white dark:bg-black/30 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search @username, comment, reason..."
                className="w-full pl-9 pr-3 py-2 rounded-xl text-xs font-medium bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Delivery Logs Table / Cards */}
        {loadingLogs && logs.length === 0 ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center">
            <AlertTriangle className="w-9 h-9 mx-auto text-slate-300 dark:text-slate-600 mb-2.5" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              No Comment-to-DM logs found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Jab bhi kisi automated post par naya comment aayega, uska Success / Failed / Not Started status yaha live dikhega.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Commenter & Comment</th>
                    <th className="py-3 px-4">Post</th>
                    <th className="py-3 px-4">DM Status & Reason</th>
                    <th className="py-3 px-4">Comment Reply</th>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5 text-sm">
                  {logs.map((item) => {
                    const liveMedia = mediaMap.get(String(item.mediaId));
                    const thumb = liveMedia?.thumbnail_url || liveMedia?.media_url || item.mediaThumbnail || '';
                    const caption = liveMedia?.caption || item.mediaCaption || `Post ${item.mediaId}`;
                    const canRetry = item.dmStatus === 'failed' || item.dmStatus === 'not_started';

                    return (
                      <tr key={item._id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <div className="font-bold text-slate-900 dark:text-white text-xs">
                            @{item.commenterUsername || 'instagram_user'}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                            {item.commentText || '—'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 max-w-[220px]">
                          <div className="flex items-center gap-2.5">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt="Post"
                                className="w-9 h-9 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-black/40"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-white/5 shrink-0" />
                            )}
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 line-clamp-2">
                              {caption}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 max-w-[280px]">
                          <div className="flex flex-col items-start gap-1">
                            {renderDmStatusBadge(item.dmStatus)}
                            {item.reason && (
                              <span
                                className={`text-[11px] leading-snug ${
                                  item.dmStatus === 'failed'
                                    ? 'text-rose-600 dark:text-rose-400 font-medium'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {item.reason}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {renderReplyStatusBadge(item.commentReplyStatus)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            {formatDateTime(item.lastAttemptAt || item.updatedAt || item.createdAt)}
                          </div>
                          {item.attempts > 1 && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {item.attempts} attempts
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {canRetry ? (
                            <button
                              onClick={() => handleRetryLog(item)}
                              disabled={retryingLogId === item._id}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white transition-colors shadow-sm"
                            >
                              {retryingLogId === item._id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              {item.dmStatus === 'failed' ? 'Retry' : 'Send Now'}
                            </button>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Done
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-white/5">
              {logs.map((item) => {
                const liveMedia = mediaMap.get(String(item.mediaId));
                const thumb = liveMedia?.thumbnail_url || liveMedia?.media_url || item.mediaThumbnail || '';
                const caption = liveMedia?.caption || item.mediaCaption || `Post ${item.mediaId}`;
                const canRetry = item.dmStatus === 'failed' || item.dmStatus === 'not_started';

                return (
                  <div key={item._id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          @{item.commenterUsername || 'instagram_user'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatDateTime(item.lastAttemptAt || item.updatedAt || item.createdAt)}
                        </div>
                      </div>
                      {renderDmStatusBadge(item.dmStatus)}
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-white/5 p-2.5 rounded-xl">
                      {item.commentText || '—'}
                    </p>

                    {item.reason && (
                      <p
                        className={`text-[11px] ${
                          item.dmStatus === 'failed'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.reason}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 min-w-0">
                        {thumb && (
                          <img src={thumb} alt="Post" className="w-7 h-7 rounded-lg object-cover shrink-0" />
                        )}
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {caption}
                        </span>
                      </div>

                      {canRetry && (
                        <button
                          onClick={() => handleRetryLog(item)}
                          disabled={retryingLogId === item._id}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white shrink-0"
                        >
                          {retryingLogId === item._id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {item.dmStatus === 'failed' ? 'Retry' : 'Send Now'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* APPLY TO OTHER REELS / POSTS MODAL */}
      {applySourceAuto && (
        <div
          className="fixed inset-0 z-[180] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => !applyingBulk && setApplySourceAuto(null)}
        >
          <div
            className="bg-white dark:bg-[#111827] rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Copy className="w-4 h-4 text-[#FF6A00]" />
                  Apply Rule to Other Reels / Posts
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  Source: {applySourceAuto.ruleName || applySourceAuto.mediaCaption || applySourceAuto.dmMessage}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !applyingBulk && setApplySourceAuto(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0 bg-slate-50/70 dark:bg-black/20">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={applySearch}
                    onChange={(e) => setApplySearch(e.target.value)}
                    placeholder="Search caption or post ID..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-white dark:bg-[#0b1220] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#FF6A00]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setApplyReelsOnly((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors shrink-0 ${
                    applyReelsOnly
                      ? 'bg-orange-50 text-[#FF6A00] border-orange-200 dark:bg-orange-500/15 dark:border-orange-500/30'
                      : 'bg-white text-slate-600 border-slate-200 dark:bg-[#0b1220] dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  {applyReelsOnly ? 'Reels Only' : 'All Posts'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const candidateIds = applyCandidates.map((m) => String(m.id));
                    const allSelected = candidateIds.length > 0 && candidateIds.slice(0, 50).every((id) => applySelectedIds.includes(id));
                    if (allSelected) {
                      setApplySelectedIds([]);
                    } else {
                      if (candidateIds.length > 50) {
                        toast('Max 50 reels can be applied in one batch — first 50 selected.');
                      }
                      setApplySelectedIds(candidateIds.slice(0, 50));
                    }
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-200/70 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 shrink-0"
                >
                  {applyCandidates.length > 0 && applyCandidates.slice(0, 50).every((m) => applySelectedIds.includes(String(m.id)))
                    ? 'Clear All'
                    : 'Select All'}
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyOverwrite}
                  onChange={(e) => setApplyOverwrite(e.target.checked)}
                  className="rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
                />
                Overwrite existing rules (Custom Override posts bhi replace hongi; unchecked = safely skip)
              </label>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-white/5">
              {applyCandidates.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No matching {applyReelsOnly ? 'reels' : 'posts'} found. Try toggling "{applyReelsOnly ? 'Reels Only' : 'All Posts'}".
                </div>
              ) : (
                applyCandidates.map((m) => {
                  const idStr = String(m.id);
                  const checked = applySelectedIds.includes(idStr);
                  const hasRule = configuredMediaIds.has(idStr);
                  const thumb = m.thumbnail_url || m.media_url || '';
                  return (
                    <button
                      key={idStr}
                      type="button"
                      onClick={() => toggleApplyMediaId(idStr)}
                      className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors ${
                        checked
                          ? 'bg-orange-50/70 dark:bg-orange-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[#FF6A00] border-[#FF6A00] text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0b1220]'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </div>
                      {thumb ? (
                        <img
                          src={thumb}
                          alt="Reel"
                          className="w-11 h-11 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-black/40"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0 text-[10px] font-bold text-slate-400">
                          {m.media_type || 'POST'}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[10px] font-bold uppercase text-pink-500">
                            {m.media_product_type || m.media_type || 'POST'}
                          </span>
                          {hasRule && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                              Already has rule
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-1">
                          {m.caption || `Post ${idStr}`}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-[#111827] shrink-0">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span className="tabular-nums">{applySelectedIds.length}</span> selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setApplySourceAuto(null)}
                  disabled={applyingBulk}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApplyToReels}
                  disabled={applyingBulk || applySelectedIds.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#FF6A00] hover:bg-[#FF6A00]/90 disabled:opacity-40 text-white"
                >
                  {applyingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5" />}
                  Apply to {applySelectedIds.length || ''} {applySelectedIds.length === 1 ? 'Reel' : 'Reels'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
