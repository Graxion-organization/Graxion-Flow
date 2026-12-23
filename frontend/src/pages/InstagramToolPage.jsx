import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Instagram, 
  Search, 
  Send, 
  MessageCircle, 
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ChevronRight,
  User as UserIcon,
  CheckCircle2,
  AlertCircle,
  Cpu,
  BarChart3,
  Bot,
  ListChecks
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../services/api';
import { getSocket } from '../utils/socket';
import CommentDmTracker from '../components/instagram/CommentDmTracker';
import AutoDmBuilderModal from '../components/instagram/AutoDmBuilderModal';

export default function InstagramTool() {
  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [mediaItems, setMediaItems] = useState([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  
  const [selectedMedia, setSelectedMedia] = useState(null);
  const [comments, setComments] = useState([]);
  const [loadingComments, setLoadingComments] = useState(false);
  
  const [selectedComment, setSelectedComment] = useState(null); // If null, we comment on media. If set, we reply to comment.
  const [messageText, setMessageText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [accountStats, setAccountStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [autoReplyProgress, setAutoReplyProgress] = useState(null); // { status, processed, total }
  const [postAIToggles, setPostAIToggles] = useState({});

  const [mobileMenuMedia, setMobileMenuMedia] = useState(null);
  const longPressTimer = useRef(null);

  const socketRef = useRef(null);
  
  // View Switcher & Comment-to-DM Tracker State
  const [activeView, setActiveView] = useState('inbox'); // 'inbox' | 'comment_dm'
  const [automationsMap, setAutomationsMap] = useState({});
  const [trackerRefreshNonce, setTrackerRefreshNonce] = useState(0);

  // Post Automation Modal State
  const [showAutoReplyModal, setShowAutoReplyModal] = useState(false);
  const [autoReplyTargetMedia, setAutoReplyTargetMedia] = useState(null);
  const [autoReplyConfig, setAutoReplyConfig] = useState({
    ruleName: '',
    scope: 'post',
    applyToMediaTypes: 'REELS_ONLY',
    syncLinkedNonCustom: false,
    sourceTemplateId: null,
    isCustomized: false,
    linkedNonCustomCount: 0,
    triggerType: 'ALL_COMMENTS',
    keywords: '',
    dmMessage: '',
    commentReply: '',
    isActive: true,
    templateType: 'auto',
    buttons: [],
    hasButton: false,
    buttonText: '',
    buttonNextMessage: '',
    buttonNextLink: ''
  });
  const [loadingAutoReply, setLoadingAutoReply] = useState(false);
  const [savingAutoReply, setSavingAutoReply] = useState(false);

  const syncAutomationsMap = React.useCallback((list = []) => {
    const next = {};
    (Array.isArray(list) ? list : []).forEach((a) => {
      if (a?.mediaId && a.mediaId !== '__future_reels__' && a.scope !== 'future_reels') {
        next[String(a.mediaId)] = a;
      }
    });
    setAutomationsMap(next);
  }, []);


  const selectedMediaRef = useRef(null);
  useEffect(() => {
    selectedMediaRef.current = selectedMedia;
  }, [selectedMedia]);

  const selectedAccountRef = useRef(null);
  useEffect(() => {
    selectedAccountRef.current = selectedAccount;
  }, [selectedAccount]);

  // Initialize Socket
  useEffect(() => {
    const socket = getSocket();
    socketRef.current = socket;

    const handleProgress = (data) => {
      // data: { mediaId, processed, total, status }
      const currentMedia = selectedMediaRef.current;
      const currentAccount = selectedAccountRef.current;
      if (currentMedia && currentAccount && data.mediaId === currentMedia.id) {
        setAutoReplyProgress(data);
        if (data.status === 'completed') {
          setTimeout(() => {
            setAutoReplyProgress(null);
            fetchComments(currentMedia, currentAccount, true); // refresh to see AI replies silently
          }, 2000);
        }
      }
    };

    const handleNewComment = (data) => {
      console.log('[Socket] new_instagram_comment received:', data);
      const currentMedia = selectedMediaRef.current;
      const currentAccount = selectedAccountRef.current;
      // Meta webhook mediaId sometimes corresponds to a child carousel item, 
      // which won't match the parent currentMedia.id. Rely on accountId match instead.
      if (currentMedia && currentAccount && String(data.accountId) === String(currentAccount._id)) {
        console.log('[Socket] Refreshing comments for media silently:', currentMedia.id);
        fetchComments(currentMedia, currentAccount, true); // true = silent refresh
      }
    };

    const handleAutomationAttached = (data) => {
      const currentAccount = selectedAccountRef.current;
      if (currentAccount && data && String(data.accountId) === String(currentAccount._id)) {
        setTrackerRefreshNonce((n) => n + 1);
      }
    };

    socket?.on('ig_auto_reply_progress', handleProgress);
    socket?.on('new_instagram_comment', handleNewComment);
    socket?.on('post_automation_attached', handleAutomationAttached);

    return () => {
      socket?.off('ig_auto_reply_progress', handleProgress);
      socket?.off('new_instagram_comment', handleNewComment);
      socket?.off('post_automation_attached', handleAutomationAttached);
    };
  }, []);

  // Auto-poll comments every 10 seconds when a post is selected (live refresh)
  useEffect(() => {
    if (!selectedMedia || !selectedAccount) return;

    const interval = setInterval(() => {
      fetchComments(selectedMedia, selectedAccount, true); // silent refresh
    }, 10000);

    return () => clearInterval(interval);
  }, [selectedMedia, selectedAccount]);

  // Handle mobile hardware back button
  useEffect(() => {
    const handlePopState = (e) => {
      if (selectedMedia) {
        setSelectedMedia(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [selectedMedia]);

  const handleCloseChat = () => {
    if (window.history.state?.chatOpen) {
      window.history.back();
    } else {
      setSelectedMedia(null);
    }
  };

  // Fetch Accounts on mount
  useEffect(() => {
    fetchAccounts();
  }, []);

  const fetchAccounts = async () => {
    setLoadingAccounts(true);
    try {
      // JWT via cookies
      const res = await api.get(`/instagram/manual/accounts`);
      const fetchedAccounts = Array.isArray(res.data?.data?.accounts) ? res.data.data.accounts : [];
      setAccounts(fetchedAccounts);
      if (fetchedAccounts.length > 0) {
        fetchMedia(fetchedAccounts[0]);
      }
    } catch (err) {
      toast.error('Failed to load Instagram accounts');
    } finally {
      setLoadingAccounts(false);
    }
  };

  const fetchMedia = async (account) => {
    setSelectedAccount(account);
    setSelectedMedia(null);
    setComments([]);
    setAccountStats(null);
    setAutoReplyProgress(null);
    setLoadingMedia(true);
    setLoadingStats(true);
    
    try {
      // JWT via cookies
      // Fetch stats in parallel
      api.get(`/instagram/manual/${account._id}/stats`).then(res => {
        setAccountStats(res.data.data);
      }).catch(err => console.error("Failed stats:", err))
      .finally(() => setLoadingStats(false));

      const [res, togglesRes, autosRes] = await Promise.all([
        api.get(`/instagram/manual/${account._id}/media`),
        api.get(`/social-hub/posts/ai-toggles`).catch(() => ({ data: { data: [] } })),
        api.get(`/post-automations`, { params: { platform: 'instagram', accountId: account._id } }).catch(() => ({ data: { data: { automations: [] } } }))
      ]);
      setMediaItems(Array.isArray(res.data?.data?.media) ? res.data.data.media : []);
      
      const map = {};
      (Array.isArray(togglesRes.data?.data) ? togglesRes.data.data : []).forEach(t => { if (t?.mediaId) map[t.mediaId] = t.isAiEnabled; });
      setPostAIToggles(map);
      syncAutomationsMap(Array.isArray(autosRes.data?.data?.automations) ? autosRes.data.data.automations : []);
    } catch (err) {
      toast.error('Failed to fetch media for this account');
    } finally {
      setLoadingMedia(false);
    }
  };

  const fetchComments = async (media, accountOverride = null, isSilent = false) => {
    const accountToUse = accountOverride || selectedAccount;
    
    if (!isSilent) {
      if (!selectedMedia) {
        window.history.pushState({ chatOpen: true }, '');
      }
      setSelectedMedia(media);
      setSelectedComment(null);
      setAutoReplyProgress(null);
      setLoadingComments(true);
    }
    
    try {
      // JWT via cookies
      const res = await api.get(`/instagram/manual/${accountToUse._id}/media/${media.id}/comments`);
      const fetchedComments = Array.isArray(res.data?.data?.comments) ? res.data.data.comments : [];
      const sortedComments = [...fetchedComments].sort((a, b) => new Date(b.timestamp || b.createdAt || b.created_time) - new Date(a.timestamp || a.createdAt || a.created_time));
      setComments(sortedComments);
    } catch (err) {
      if (!isSilent) toast.error('Failed to fetch comments for this post');
    } finally {
      if (!isSilent) setLoadingComments(false);
    }
  };

  const handleSendComment = async () => {
    if (!messageText.trim()) {
      return toast.error("Please enter a message");
    }

    setIsSending(true);
    try {
      // JWT via cookies
      const targetId = selectedComment ? selectedComment.id : selectedMedia.id;
      const type = selectedComment ? 'comment' : 'media';

      await api.post(`/instagram/manual/comment`, {
        accountId: selectedAccount._id,
        targetId,
        type,
        text: messageText
      });
      
      toast.success(type === 'comment' ? 'Reply sent successfully!' : 'Comment posted successfully!');
      setMessageText('');
      
      // Refresh comments
      if (selectedMedia) {
        fetchComments(selectedMedia);
      }
    } catch (err) {
      toast.error('Failed to send comment');
      console.error(err);
    } finally {
      setIsSending(false);
    }
  };

  const handleToggleBot = async () => {
    if (!selectedAccount) return;
    const newState = !selectedAccount.commentBotEnabled;
    try {
      // Toggle both comment bot and messenger bot
      await api.patch(`/instagram/${selectedAccount._id}/bot`, { 
        commentBotEnabled: newState,
        messengerBotEnabled: newState
      });
      setSelectedAccount({ ...selectedAccount, commentBotEnabled: newState, messengerBotEnabled: newState });
      setAccounts(accounts.map(acc => acc._id === selectedAccount._id ? { ...acc, commentBotEnabled: newState } : acc));
      toast.success(newState ? 'Comment Bot Enabled!' : 'Comment Bot Disabled!');
    } catch (err) {
      toast.error('Failed to update bot settings');
    }
  };

  const fetchPostAutomation = async (mediaOverride = null) => {
    const isMediaObj = mediaOverride && typeof mediaOverride === 'object' && mediaOverride.id;
    const mediaToUse = isMediaObj ? mediaOverride : selectedMedia;
    if (!mediaToUse || !selectedAccount) return;
    setAutoReplyTargetMedia(mediaToUse);
    setLoadingAutoReply(true);
    try {
      const res = await api.get(`/post-automations/instagram/${selectedAccount._id}/${mediaToUse.id}`);
      if (res.data.data) {
        const loaded = res.data.data;
        const normalizedButtons = Array.isArray(loaded.buttons) && loaded.buttons.length > 0
          ? loaded.buttons
          : loaded.hasButton && (loaded.buttonText || loaded.buttonNextMessage || loaded.buttonNextLink)
            ? [{
                buttonId: 'legacy_btn_0',
                title: loaded.buttonText || 'Learn More',
                actionType: !loaded.buttonNextMessage && loaded.buttonNextLink ? 'open_url' : 'send_message',
                responseMessage: loaded.buttonNextMessage || '',
                url: loaded.buttonNextLink || '',
                urlButtonTitle: loaded.buttonNextLink ? (loaded.buttonText || 'Open Link') : '',
                order: 0,
                clickCount: 0,
              }]
            : [];
        setAutoReplyConfig({
          ...loaded,
          ruleName: loaded.ruleName || '',
          scope: loaded.scope === 'future_reels' ? 'future_reels' : 'post',
          applyToMediaTypes: loaded.applyToMediaTypes === 'ALL' ? 'ALL' : 'REELS_ONLY',
          syncLinkedNonCustom: false,
          sourceTemplateId: loaded.sourceTemplateId || null,
          isCustomized: Boolean(loaded.isCustomized),
          linkedNonCustomCount: loaded.linkedNonCustomCount || 0,
          templateType: loaded.templateType || 'auto',
          buttons: normalizedButtons,
          keywords: Array.isArray(loaded.keywords) ? loaded.keywords.join(', ') : String(loaded.keywords || '')
        });
      } else {
        setAutoReplyConfig({
          ruleName: '',
          scope: 'post',
          applyToMediaTypes: 'REELS_ONLY',
          syncLinkedNonCustom: false,
          sourceTemplateId: null,
          isCustomized: false,
          linkedNonCustomCount: 0,
          triggerType: 'ALL_COMMENTS',
          keywords: '',
          dmMessage: '',
          commentReply: '',
          isActive: true,
          templateType: 'auto',
          buttons: [],
          hasButton: false,
          buttonText: '',
          buttonNextMessage: '',
          buttonNextLink: ''
        });
      }
      setShowAutoReplyModal(true);
    } catch (err) {
      toast.error('Failed to fetch post automation config');
    } finally {
      setLoadingAutoReply(false);
    }
  };

  const openDefaultFutureReelsRule = (existingRule = null) => {
    if (!selectedAccount) return;
    setAutoReplyTargetMedia({
      id: '__future_reels__',
      caption: 'Auto-Apply to Next Reels',
      media_type: 'REELS',
    });
    if (existingRule) {
      const normalizedButtons = Array.isArray(existingRule.buttons) ? existingRule.buttons : [];
      setAutoReplyConfig({
        ...existingRule,
        ruleName: existingRule.ruleName || '',
        scope: 'future_reels',
        applyToMediaTypes: existingRule.applyToMediaTypes === 'ALL' ? 'ALL' : 'REELS_ONLY',
        syncLinkedNonCustom: false,
        linkedNonCustomCount: existingRule.linkedNonCustomCount || 0,
        templateType: existingRule.templateType || 'auto',
        buttons: normalizedButtons,
        keywords: Array.isArray(existingRule.keywords)
          ? existingRule.keywords.join(', ')
          : String(existingRule.keywords || ''),
      });
    } else {
      setAutoReplyConfig({
        ruleName: 'Default Next-Reels Rule',
        scope: 'future_reels',
        applyToMediaTypes: 'REELS_ONLY',
        syncLinkedNonCustom: false,
        sourceTemplateId: null,
        isCustomized: false,
        linkedNonCustomCount: 0,
        triggerType: 'KEYWORD',
        keywords: '',
        dmMessage: '',
        commentReply: '',
        isActive: true,
        templateType: 'auto',
        buttons: [],
        hasButton: false,
        buttonText: '',
        buttonNextMessage: '',
        buttonNextLink: '',
      });
    }
    setShowAutoReplyModal(true);
  };

  const savePostAutomation = async () => {
    const isFutureDefault = autoReplyConfig.scope === 'future_reels';
    const targetMedia = isFutureDefault
      ? { id: '__future_reels__', caption: autoReplyConfig.ruleName || 'Auto-Apply to Next Reels' }
      : (autoReplyTargetMedia || selectedMedia);
    if (!targetMedia || !selectedAccount) {
      return toast.error('No post selected.');
    }
    if (!autoReplyConfig.dmMessage || !autoReplyConfig.commentReply) {
      return toast.error('DM message and comment reply are required.');
    }
    const parsedKeywords = (typeof autoReplyConfig.keywords === 'string'
      ? autoReplyConfig.keywords.split(',')
      : Array.isArray(autoReplyConfig.keywords)
        ? autoReplyConfig.keywords
        : []
    ).map(k => String(k).trim()).filter(Boolean);
    if (autoReplyConfig.triggerType === 'KEYWORD' && parsedKeywords.length === 0) {
      return toast.error('Please enter at least one keyword (comma separated).');
    }
    const cleanButtons = (Array.isArray(autoReplyConfig.buttons) ? autoReplyConfig.buttons : []).map((btn, idx) => ({
      ...btn,
      title: String(btn.title || '').trim(),
      responseMessage: String(btn.responseMessage || '').trim(),
      url: String(btn.url || '').trim(),
      urlButtonTitle: String(btn.urlButtonTitle || '').trim(),
      order: idx,
    }));
    const firstBtn = cleanButtons[0] || null;
    setSavingAutoReply(true);
    try {
      const res = await api.post(`/post-automations`, {
        platform: 'instagram',
        accountId: selectedAccount._id,
        mediaId: targetMedia.id,
        ruleName: autoReplyConfig.ruleName || '',
        scope: isFutureDefault ? 'future_reels' : 'post',
        applyToMediaTypes: autoReplyConfig.applyToMediaTypes || 'REELS_ONLY',
        syncLinkedNonCustom: Boolean(autoReplyConfig.syncLinkedNonCustom),
        mediaCaption: targetMedia.caption || '',
        mediaThumbnail: targetMedia.thumbnail_url || targetMedia.media_url || '',
        mediaType: targetMedia.media_type || '',
        triggerType: autoReplyConfig.triggerType,
        keywords: parsedKeywords,
        dmMessage: autoReplyConfig.dmMessage,
        commentReply: autoReplyConfig.commentReply,
        isActive: autoReplyConfig.isActive,
        templateType: autoReplyConfig.templateType || 'auto',
        buttons: cleanButtons,
        hasButton: cleanButtons.length > 0,
        buttonText: firstBtn ? firstBtn.title : '',
        buttonNextMessage: firstBtn ? firstBtn.responseMessage : '',
        buttonNextLink: firstBtn ? firstBtn.url : ''
      });
      if (!isFutureDefault && res.data?.data) {
        setAutomationsMap(prev => ({ ...prev, [String(targetMedia.id)]: res.data.data }));
      }
      setTrackerRefreshNonce(n => n + 1);
      const syncedCount = res.data?.syncedLinkedCount || 0;
      toast.success(
        isFutureDefault
          ? (syncedCount > 0
              ? `Default Next-Reels rule saved & ${syncedCount} linked post(s) updated`
              : 'Default Next-Reels rule saved')
          : 'Post automation saved successfully'
      );
      setShowAutoReplyModal(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save post automation config');
    } finally {
      setSavingAutoReply(false);
    }
  };

  const handleToggleAI = async (e, platform, accountId, mediaId, currentToggleState) => {
    e.stopPropagation();
    if (!mediaId) {
      toast.error('Cannot toggle AI for an unknown post.');
      return;
    }
    try {
      const newState = !currentToggleState;
      await api.post('/social-hub/posts/ai-toggle', { platform, accountId, mediaId, isAiEnabled: newState });
      setPostAIToggles(prev => ({ ...prev, [mediaId]: newState }));
      toast.success(`AI Agent ${newState ? 'enabled' : 'disabled'} for this post`);
    } catch (err) {
      toast.error('Failed to toggle AI state');
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0b101e] rounded-2xl border border-slate-200 dark:border-white/5 overflow-hidden shadow-sm">
      
      {/* COMPACT TOOLBAR */}
      <div className="flex items-center justify-between p-2 lg:p-3 border-b border-slate-200 dark:border-white/5 bg-slate-50 dark:bg-white/5 shrink-0">
        <div className="flex items-center gap-2 lg:gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-pink-500 to-orange-400 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Instagram size={16} />
          </div>
          {accounts.length > 0 ? (
            <select 
              className="bg-transparent font-bold text-sm text-slate-800 dark:text-gray-100 outline-none cursor-pointer hover:bg-slate-200 dark:hover:bg-white/10 px-2 py-1.5 rounded-lg transition-colors appearance-none"
              value={selectedAccount?._id || ''}
              onChange={(e) => {
                const acc = accounts.find(a => a._id === e.target.value);
                if (acc) fetchMedia(acc);
              }}
            >
              {accounts.map(a => (
                <option key={a._id} value={a._id} className="text-slate-800 dark:bg-[#0f172a] dark:text-gray-100">
                  @{a.igUsername || 'Unknown'}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm font-bold text-slate-400 px-2">No Accounts</span>
          )}
        </div>
        
        {selectedAccount && (
          <div className="flex items-center gap-1.5 lg:gap-2 flex-wrap justify-end">
            {/* VIEW TABS: POSTS INBOX vs COMMENT-TO-DM LIST */}
            <div className="flex items-center bg-slate-200/70 dark:bg-black/30 p-0.5 rounded-xl border border-slate-200 dark:border-white/10">
              <button
                onClick={() => setActiveView('inbox')}
                className={`px-2.5 lg:px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeView === 'inbox'
                    ? 'bg-white dark:bg-[#1e293b] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Posts & Comments</span>
                <span className="sm:hidden">Inbox</span>
              </button>
              <button
                onClick={() => setActiveView('comment_dm')}
                className={`px-2.5 lg:px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeView === 'comment_dm'
                    ? 'bg-white dark:bg-[#1e293b] text-indigo-600 dark:text-indigo-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>Comment-to-DM</span>
                {Object.keys(automationsMap).length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-md text-[10px] font-extrabold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                    {Object.keys(automationsMap).length}
                  </span>
                )}
              </button>
            </div>

            {/* DESKTOP PER-POST ACTIONS */}
            {activeView === 'inbox' && selectedMedia && (
              <div className="hidden lg:flex items-center gap-2 mr-1 lg:mr-2 border-r border-slate-200 dark:border-white/10 pr-2 lg:pr-3">
                 <button onClick={() => fetchPostAutomation(selectedMedia)} disabled={loadingAutoReply} className="p-1.5 lg:px-3 lg:py-1.5 bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5">
                   {loadingAutoReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
                   <span>Auto-DM</span>
                 </button>
                 <button onClick={async () => {
                     try {
                       await api.post(`/instagram/manual/auto-reply-post`, { accountId: selectedAccount._id, mediaId: selectedMedia.id });
                       toast.success('AI is replying in background!');
                     } catch(e) { toast.error('Failed to start AI'); }
                   }} className="p-1.5 lg:px-3 lg:py-1.5 bg-purple-500/10 text-purple-500 hover:bg-purple-500/20 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5">
                   <Cpu className="w-4 h-4" /> <span>AI Reply All</span>
                 </button>
              </div>
            )}

            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-black/20 rounded-xl border border-slate-200 dark:border-white/5">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Account AI</span>
              <button 
                onClick={handleToggleBot}
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${selectedAccount.commentBotEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
              >
                <span className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${selectedAccount.commentBotEnabled ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
              </button>
            </div>
            
            {selectedMedia && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-black/20 rounded-xl border border-slate-200 dark:border-white/5">
                <span className="text-[11px] font-bold text-blue-500 dark:text-blue-400 uppercase tracking-wider">Post AI</span>
                <button 
                  onClick={(e) => {
                    const isEnabled = postAIToggles[selectedMedia.id] !== false;
                    handleToggleAI(e, 'instagram', selectedAccount._id, selectedMedia.id, isEnabled);
                  }}
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors shadow-inner ${postAIToggles[selectedMedia?.id] !== false ? 'bg-blue-500' : 'bg-slate-300 dark:bg-slate-600'}`}
                >
                  <span className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition-transform ${postAIToggles[selectedMedia?.id] !== false ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
                </button>
              </div>
            )}
            
            <button onClick={async () => {
                try {
                  await api.post(`/instagram/manual/trigger-worker`, {});
                  toast.success('Sync started in background');
                } catch(e) {
                  toast.error('Failed to start sync');
                }
              }} 
              title="Force Sync DMs"
              className="p-1.5 lg:px-3 lg:py-1.5 bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 rounded-xl transition-colors font-bold flex items-center gap-2 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" /> <span className="hidden lg:inline">Sync</span>
            </button>
            <button onClick={fetchAccounts} className="p-1.5 bg-slate-100 dark:bg-white/10 hover:bg-white/20 rounded-xl transition-colors text-slate-500 dark:text-gray-400">
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAccounts ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {loadingAccounts && !selectedAccount ? (
        <div className="flex-1 flex justify-center items-center"><Loader2 className="w-8 h-8 animate-spin text-pink-500" /></div>
      ) : !selectedAccount ? (
        <div className="flex-1 flex justify-center items-center text-slate-400 dark:text-gray-500 text-sm font-medium">No connected accounts found. Connect an account first.</div>
      ) : activeView === 'comment_dm' ? (
        <CommentDmTracker
          selectedAccount={selectedAccount}
          mediaItems={mediaItems}
          onConfigurePost={(media) => fetchPostAutomation(media)}
          onConfigureDefaultRule={openDefaultFutureReelsRule}
          onAutomationsChanged={syncAutomationsMap}
          refreshNonce={trackerRefreshNonce}
        />
      ) : (
        <div className="flex-1 flex min-h-0 relative">
          
          {/* LEFT PANE: POSTS INBOX */}
          <div className={`w-full lg:w-[320px] xl:w-[350px] flex-col border-r border-slate-200 dark:border-white/5 bg-slate-50/50 dark:bg-black/20 shrink-0 h-full ${selectedMedia ? 'hidden lg:flex' : 'flex'}`}>
            <div className="p-3 border-b border-slate-200 dark:border-white/5 shrink-0 flex items-center justify-between bg-white/50 dark:bg-[#0b101e]/50 backdrop-blur-md">
              <h2 className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Inbox</h2>
              {accountStats && accountStats.pendingComments > 0 && (
                <span className="text-[10px] bg-rose-500 text-white px-2 py-0.5 rounded-full font-bold shadow-sm">
                  {accountStats.pendingComments} Unread
                </span>
              )}
            </div>
            
            <div className="flex-1 overflow-y-auto custom-scrollbar">
              {loadingMedia ? (
                <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-pink-500" /></div>
              ) : mediaItems.length === 0 ? (
                <div className="text-center text-slate-400 dark:text-gray-500 text-xs py-8">No posts found.</div>
              ) : (
                mediaItems.map(media => (
                  <button
                    key={media.id}
                    onClick={() => fetchComments(media)}
                    onTouchStart={() => {
                      longPressTimer.current = setTimeout(() => {
                        setMobileMenuMedia(media);
                      }, 500);
                    }}
                    onTouchEnd={() => clearTimeout(longPressTimer.current)}
                    onTouchMove={() => clearTimeout(longPressTimer.current)}
                    className={`w-full text-left p-3 border-b transition-all flex gap-3 ${
                      selectedMedia?.id === media.id 
                        ? 'bg-blue-50 dark:bg-white/10 border-blue-100 dark:border-transparent relative' 
                        : 'border-slate-100 dark:border-white/5 hover:bg-white dark:hover:bg-white/5'
                    }`}
                  >
                    {selectedMedia?.id === media.id && (
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-blue-500"></div>
                    )}
                    <img 
                      src={media.thumbnail_url || media.media_url || 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'} 
                      alt="Post" 
                      className="w-12 h-12 object-cover rounded-xl shrink-0 shadow-sm bg-slate-200 dark:bg-black/40"
                      onError={(e) => { e.target.src = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'; }}
                    />
                    <div className="flex-1 min-w-0 flex flex-col justify-center">
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span className="text-[10px] font-bold text-pink-500 uppercase tracking-wider">{media.media_type}</span>
                        {automationsMap[String(media.id)] && (
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                              automationsMap[String(media.id)].isActive
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                            }`}
                          >
                            {automationsMap[String(media.id)].isActive ? 'DM On' : 'DM Paused'}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-slate-800 dark:text-gray-200 line-clamp-1 leading-tight">
                        {media.caption || 'No caption'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* RIGHT PANE: CHAT VIEW */}
          <div className={`flex-1 flex-col bg-white dark:bg-[#0b101e] h-full ${!selectedMedia ? 'hidden lg:flex' : 'flex fixed inset-0 z-[100] lg:relative lg:inset-auto lg:bg-transparent lg:z-auto'}`}>
            {!selectedMedia ? (
              <div className="text-center text-slate-400 dark:text-gray-500 text-sm py-8 h-full flex flex-col items-center justify-center">
                <MessageCircle className="w-12 h-12 mb-4 opacity-20" />
                Select a post to view its comments
              </div>
            ) : (
              <>
                {/* Chat Header */}
                <div className="p-3 border-b border-slate-200 dark:border-white/5 shrink-0 flex justify-between items-center bg-white/90 dark:bg-[#0b101e]/90 backdrop-blur-md z-10 absolute top-0 left-0 right-0 lg:hidden">
                  <div className="flex items-center gap-3">
                    <button 
                      onClick={handleCloseChat}
                      className="lg:hidden p-1.5 -ml-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 transition-colors text-slate-500"
                    >
                      <ChevronRight className="w-5 h-5 rotate-180" />
                    </button>
                    <div className="flex items-center gap-2">
                      <img src={selectedMedia.thumbnail_url || selectedMedia.media_url} className="w-8 h-8 rounded-lg object-cover" />
                      <div className="flex flex-col">
                        <span className="font-bold text-sm text-slate-800 dark:text-gray-100 leading-tight">Post Comments</span>
                        <span className="text-[10px] text-slate-500 truncate max-w-[150px] sm:max-w-[200px]">{selectedMedia.caption}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                {autoReplyProgress && (
                  <div className="absolute top-[57px] lg:top-0 left-0 right-0 bg-purple-500/10 border-b border-purple-500/20 p-2 z-10 backdrop-blur-md">
                    <div className="flex justify-between text-[10px] font-bold text-purple-500 mb-1 px-1">
                      <span>{autoReplyProgress.status === 'completed' ? 'Completed!' : 'AI Processing...'}</span>
                      <span>{autoReplyProgress.processed} / {autoReplyProgress.total}</span>
                    </div>
                    <div className="w-full bg-black/10 rounded-full h-1 overflow-hidden">
                      <div className="bg-purple-500 h-1 transition-all duration-300" style={{ width: `${autoReplyProgress.total > 0 ? (autoReplyProgress.processed / autoReplyProgress.total) * 100 : 0}%` }}></div>
                    </div>
                  </div>
                )}

                {/* Chat Messages */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 lg:p-6 space-y-6 pt-20 lg:pt-6 pb-20">
                  {loadingComments ? (
                    <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-blue-500" /></div>
                  ) : comments.length === 0 ? (
                    <div className="text-center text-slate-400 dark:text-gray-500 text-xs py-8">No comments on this post yet.</div>
                  ) : (
                    comments.map(comment => {
                      const commentUsername = String(comment.username || comment.from?.username || 'Instagram User');
                      const replyList = Array.isArray(comment.replies?.data) ? comment.replies.data : [];
                      return (
                      <div key={comment.id} className="flex flex-col gap-2">
                        {/* User Comment Bubble */}
                        <div className="flex gap-3">
                          <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0 overflow-hidden">
                            <span className="text-xs font-bold text-slate-500 dark:text-slate-300">{commentUsername.charAt(0).toUpperCase()}</span>
                          </div>
                          <div className="flex flex-col items-start max-w-[85%]">
                            <div className="flex items-baseline gap-2 mb-1">
                              <span className="font-bold text-xs text-slate-700 dark:text-gray-300">{commentUsername}</span>
                              <span className="text-[9px] text-slate-400">{new Date(comment.timestamp || comment.createdAt || comment.created_time).toLocaleTimeString()}</span>
                            </div>
                            <div 
                              onClick={() => setSelectedComment(comment)}
                              className={`px-4 py-2.5 rounded-2xl rounded-tl-sm text-sm cursor-pointer transition-colors shadow-sm ${
                                selectedComment?.id === comment.id 
                                  ? 'bg-blue-100 text-blue-900 border border-blue-200 dark:bg-blue-900/40 dark:text-blue-100 dark:border-blue-800' 
                                  : 'bg-slate-100 text-slate-800 dark:bg-white/5 dark:text-gray-200'
                              }`}
                            >
                              {comment.text}
                            </div>
                          </div>
                        </div>

                        {/* Replies */}
                        {replyList.map(reply => (
                          <div key={reply.id} className="flex gap-3 justify-end pl-12">
                            <div className="flex flex-col items-end max-w-[85%]">
                              <div className="flex items-baseline gap-2 mb-1">
                                <span className="text-[9px] text-slate-400">{new Date(reply.timestamp || reply.createdAt || reply.created_time).toLocaleTimeString()}</span>
                                <span className="font-bold text-xs text-pink-500">{reply.username || reply.from?.username || 'Instagram User'}</span>
                              </div>
                              <div className="px-4 py-2.5 rounded-2xl rounded-tr-sm text-sm bg-gradient-to-tr from-pink-500 to-orange-400 text-white shadow-sm">
                                {reply.text}
                              </div>
                            </div>
                            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-pink-500 to-orange-400 flex items-center justify-center shrink-0">
                              <Instagram className="w-4 h-4 text-white" />
                            </div>
                          </div>
                        ))}
                      </div>
                      );
                    })
                  )}
                </div>

                {/* Fixed Composer Footer */}
                <div className="absolute bottom-0 left-0 right-0 p-3 bg-white/90 dark:bg-[#0b101e]/90 backdrop-blur-xl border-t border-slate-200 dark:border-white/5 shrink-0 z-20">
                  {selectedComment && (
                    <div className="flex items-center justify-between mb-2 px-1">
                      <span className="text-[11px] font-bold text-blue-500 flex items-center gap-1">
                        Replying to @{selectedComment.username || selectedComment.from?.username || 'user'}
                      </span>
                      <button onClick={() => setSelectedComment(null)} className="text-[10px] font-bold text-rose-500 hover:text-rose-600 bg-rose-50 dark:bg-rose-500/10 px-2 py-0.5 rounded-md">Cancel Reply</button>
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <div className="flex-1 bg-slate-100 dark:bg-black/20 border border-slate-200 dark:border-white/10 rounded-2xl px-4 py-1.5 focus-within:border-blue-500 dark:focus-within:border-blue-500 transition-colors">
                      <textarea
                        rows={1}
                        placeholder={selectedComment ? "Type a reply..." : "Comment on post..."}
                        value={messageText}
                        onChange={e => {
                           setMessageText(e.target.value);
                           e.target.style.height = 'auto';
                           e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSendComment();
                          }
                        }}
                        className="w-full bg-transparent text-sm text-slate-800 dark:text-gray-100 focus:outline-none resize-none custom-scrollbar py-2 max-h-[100px]"
                      />
                    </div>
                    <button
                      onClick={handleSendComment}
                      disabled={isSending || !messageText.trim()}
                      className="w-10 h-10 shrink-0 bg-blue-500 hover:bg-blue-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white rounded-full flex items-center justify-center transition-all shadow-sm mb-1"
                    >
                      {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4 ml-0.5" />}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* AUTO-DM INTERACTIVE BUILDER MODAL */}
      <AutoDmBuilderModal
        isOpen={showAutoReplyModal}
        onClose={() => setShowAutoReplyModal(false)}
        selectedAccount={selectedAccount}
        targetMedia={autoReplyTargetMedia || selectedMedia}
        config={autoReplyConfig}
        setConfig={setAutoReplyConfig}
        onSave={savePostAutomation}
        saving={savingAutoReply}
      />

      {/* MOBILE LONG PRESS MENU */}
      {mobileMenuMedia && (
        <div className="fixed inset-0 z-[200] lg:hidden flex items-end justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setMobileMenuMedia(null)}>
          <div className="bg-white dark:bg-[#0f172a] w-full rounded-t-3xl p-5 flex flex-col gap-3 shadow-2xl translate-y-0 animate-slide-up" onClick={e => e.stopPropagation()}>
            <div className="w-12 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mb-2"></div>
            
            <div className="flex items-center gap-3 mb-2 px-1">
              <img 
                src={mobileMenuMedia.thumbnail_url || mobileMenuMedia.media_url || 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'} 
                className="w-10 h-10 object-cover rounded-xl shrink-0 bg-slate-100 dark:bg-black/40"
              />
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-slate-800 dark:text-gray-200 truncate">{mobileMenuMedia.caption || 'No caption'}</h3>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Post Options</span>
              </div>
            </div>
            
            <button 
              onClick={() => {
                setSelectedMedia(mobileMenuMedia);
                fetchPostAutomation(mobileMenuMedia);
                setMobileMenuMedia(null);
              }}
              className="flex items-center gap-3 w-full p-4 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/5 font-bold text-slate-700 dark:text-gray-300 transition-colors"
            >
              <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5 text-indigo-500" />
              </div>
              Auto-DM Setup
            </button>

            <button 
              onClick={() => {
                api.post(`/instagram/manual/auto-reply-post`, { accountId: selectedAccount._id, mediaId: mobileMenuMedia.id })
                  .then(() => toast.success('AI is replying in background!'))
                  .catch(() => toast.error('Failed to start AI'));
                setMobileMenuMedia(null);
              }}
              className="flex items-center gap-3 w-full p-4 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/5 font-bold text-slate-700 dark:text-gray-300 transition-colors"
            >
              <div className="w-10 h-10 rounded-full bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center shrink-0">
                <Cpu className="w-5 h-5 text-purple-600" />
              </div>
              AI Reply All
            </button>
            
            <button 
              onClick={(e) => {
                const isEnabled = postAIToggles[mobileMenuMedia.id] !== false;
                handleToggleAI(e, 'instagram', selectedAccount._id, mobileMenuMedia.id, isEnabled);
              }}
              className="flex items-center justify-between w-full p-4 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/5 font-bold text-slate-700 dark:text-gray-300 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5 text-blue-500" />
                </div>
                Post AI
              </div>
              <div className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors shadow-inner ${postAIToggles[mobileMenuMedia?.id] !== false ? 'bg-blue-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
                 <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${postAIToggles[mobileMenuMedia?.id] !== false ? 'translate-x-4' : 'translate-x-1'}`} />
              </div>
            </button>

            <button 
              onClick={() => {
                handleToggleBot();
                setMobileMenuMedia(null);
              }}
              className="flex items-center justify-between w-full p-4 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/5 font-bold text-slate-700 dark:text-gray-300 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5 text-slate-500" />
                </div>
                Account AI
              </div>
              <div className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${selectedAccount.commentBotEnabled ? 'bg-pink-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
                 <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${selectedAccount.commentBotEnabled ? 'translate-x-4' : 'translate-x-1'}`} />
              </div>
            </button>
            <div className="h-4"></div>
          </div>
        </div>
      )}

    </div>
  );
}
