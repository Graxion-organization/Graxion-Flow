import React, { useState, useEffect, useRef } from 'react';
import { 
  Youtube, 
  Search, 
  Send, 
  MessageCircle, 
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ChevronRight,
  CornerDownRight,
  User as UserIcon,
  CheckCircle2,
  AlertCircle,
  Cpu,
  BarChart3,
  Bot
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { getSocket } from '../utils/socket';

export default function YouTubeTool() {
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

  // Stats & Progress
  const [accountStats, setAccountStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [autoReplyProgress, setAutoReplyProgress] = useState(null); // { status, processed, total }

  const [mobileMenuMedia, setMobileMenuMedia] = useState(null);
  const longPressTimer = useRef(null);
  
  const socketRef = useRef(null);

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
      const currentMedia = selectedMediaRef.current;
      const currentAccount = selectedAccountRef.current;
      if (currentMedia && currentAccount && String(data.accountId) === String(currentAccount._id)) {
        fetchComments(currentMedia, currentAccount, true);
      }
    };

    socket?.on('yt_auto_reply_progress', handleProgress);
    socket?.on('new_youtube_comment', handleNewComment);

    return () => {
      socket?.off('yt_auto_reply_progress', handleProgress);
      socket?.off('new_youtube_comment', handleNewComment);
    };
  }, []);

  // Auto-poll comments every 10 seconds when a post is selected (live refresh)
  useEffect(() => {
    if (!selectedMedia || !selectedAccount) return;

    const interval = setInterval(() => {
      fetchComments(selectedMedia, selectedAccount, true);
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
      const res = await api.get('/youtube/manual/accounts');
      const fetchedAccounts = Array.isArray(res.data?.data?.accounts) ? res.data.data.accounts : [];
      setAccounts(fetchedAccounts);
      if (fetchedAccounts.length > 0) {
        fetchMedia(fetchedAccounts[0]);
      }
    } catch (err) {
      toast.error('Failed to load YouTube channels');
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
      // Fetch stats in parallel
      api.get(`/youtube/manual/${account._id}/stats`).then(res => {
        setAccountStats(res.data.data);
      }).catch(err => console.error("Failed stats:", err))
      .finally(() => setLoadingStats(false));

      const res = await api.get(`/youtube/manual/${account._id}/media`);
      setMediaItems(Array.isArray(res.data?.data?.media) ? res.data.data.media : []);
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
      const res = await api.get(`/youtube/manual/${accountToUse._id}/media/${media.id}/comments`);
      const fetchedComments = Array.isArray(res.data?.data?.comments) ? res.data.data.comments : [];
      const sortedComments = [...fetchedComments].sort((a, b) => {
        const dateA = a.snippet?.topLevelComment?.snippet?.publishedAt || a.publishedAt || a.createdAt;
        const dateB = b.snippet?.topLevelComment?.snippet?.publishedAt || b.publishedAt || b.createdAt;
        return new Date(dateB) - new Date(dateA);
      });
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
      const targetId = selectedComment ? selectedComment.id : selectedMedia.id;
      const type = selectedComment ? 'comment' : 'media';

      await api.post(`/youtube/manual/${selectedAccount._id}/comments/${targetId}/reply`, { text: messageText, type });
      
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
    try {
      await api.post(`/youtube/manual/${selectedAccount._id}/toggle-bot`, { enabled: !selectedAccount.commentBotEnabled });
      fetchAccounts();
    } catch(err) {
      toast.error('Failed to update bot settings');
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0b101e] rounded-2xl border border-slate-200 dark:border-white/5 overflow-hidden shadow-sm">
      
      {/* COMPACT TOOLBAR */}
      <div className="flex items-center justify-between p-2 lg:p-3 border-b border-slate-200 dark:border-white/5 bg-slate-50 dark:bg-white/5 shrink-0">
        <div className="flex items-center gap-2 lg:gap-3">
          <div className="w-8 h-8 rounded-lg bg-red-500 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Youtube size={16} />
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
                  {a.channelName || 'Unknown Channel'}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm font-bold text-slate-400 px-2">No Channels</span>
          )}
        </div>
        
        {selectedAccount && (
          <div className="flex items-center gap-1.5 lg:gap-2">
            {/* DESKTOP PER-POST ACTIONS */}
            {selectedMedia && (
              <div className="hidden lg:flex items-center gap-2 mr-1 lg:mr-2 border-r border-slate-200 dark:border-white/10 pr-2 lg:pr-3">
                 <button onClick={async () => {
                     try {
                       await api.post(`/youtube/manual/auto-reply-post`, { accountId: selectedAccount._id, mediaId: selectedMedia.id });
                       toast.success('AI is replying in background!');
                     } catch(e) { toast.error('Failed to start AI'); }
                   }} className="p-1.5 lg:px-3 lg:py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5">
                   <Cpu className="w-4 h-4" /> <span>AI Reply All</span>
                 </button>
              </div>
            )}
            
            <button onClick={async () => {
                try {
                  await api.post(`/youtube/manual/trigger-worker`, {});
                  toast.success('Sync started in background');
                } catch(e) {
                  toast.error('Failed to start sync');
                }
              }} 
              title="Force Sync DMs"
              className="p-1.5 lg:px-3 lg:py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-xl transition-colors font-bold flex items-center gap-2 text-xs"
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
        <div className="flex-1 flex justify-center items-center"><Loader2 className="w-8 h-8 animate-spin text-red-500" /></div>
      ) : !selectedAccount ? (
        <div className="flex-1 flex justify-center items-center text-slate-400 dark:text-gray-500 text-sm font-medium">No connected channels found. Connect a channel first.</div>
      ) : (
        <div className="flex-1 flex min-h-0 relative">
          
          {/* LEFT PANE: POSTS INBOX */}
          <div className={`w-full lg:w-[320px] xl:w-[350px] flex-col border-r border-slate-200 dark:border-white/5 bg-slate-50/50 dark:bg-black/20 shrink-0 h-full ${selectedMedia ? 'hidden lg:flex' : 'flex'}`}>
            <div className="p-3 border-b border-slate-200 dark:border-white/5 shrink-0 flex items-center justify-between bg-white/50 dark:bg-[#0b101e]/50 backdrop-blur-md">
              <h2 className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Inbox</h2>
              {accountStats && accountStats.pendingComments > 0 && (
                <span className="text-[10px] bg-red-500 text-white px-2 py-0.5 rounded-full font-bold shadow-sm">
                  {accountStats.pendingComments} Unread
                </span>
              )}
            </div>
            
            <div className="flex-1 overflow-y-auto custom-scrollbar">
              {loadingMedia ? (
                <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-red-500" /></div>
              ) : mediaItems.length === 0 ? (
                <div className="text-center text-slate-400 dark:text-gray-500 text-xs py-8">No videos found.</div>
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
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-red-500"></div>
                    )}
                    <img 
                      src={media.snippet?.thumbnails?.medium?.url || media.snippet?.thumbnails?.high?.url || 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'} 
                      alt="Video" 
                      className="w-12 h-12 object-cover rounded-xl shrink-0 shadow-sm bg-slate-200 dark:bg-black/40"
                      onError={(e) => { e.target.src = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'; }}
                    />
                    <div className="flex-1 min-w-0 flex flex-col justify-center">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[10px] font-bold text-red-500 uppercase tracking-wider">{media.media_type || 'VIDEO'}</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-800 dark:text-gray-200 line-clamp-1 leading-tight">
                        {media.snippet?.title || 'No Title'}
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
                Select a video to view its comments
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
                      <img src={selectedMedia.snippet?.thumbnails?.medium?.url || selectedMedia.snippet?.thumbnails?.high?.url || 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'} className="w-8 h-8 rounded-lg object-cover" />
                      <div className="flex flex-col">
                        <span className="font-bold text-sm text-slate-800 dark:text-gray-100 leading-tight">Video Comments</span>
                        <span className="text-[10px] text-slate-500 truncate max-w-[150px] sm:max-w-[200px]">{selectedMedia.snippet?.title || 'No title'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                {autoReplyProgress && (
                  <div className="absolute top-[57px] lg:top-0 left-0 right-0 bg-red-500/10 border-b border-red-500/20 p-2 z-10 backdrop-blur-md">
                    <div className="flex justify-between text-[10px] font-bold text-red-500 mb-1 px-1">
                      <span>{autoReplyProgress.status === 'completed' ? 'Completed!' : 'AI Processing...'}</span>
                      <span>{autoReplyProgress.processed} / {autoReplyProgress.total}</span>
                    </div>
                    <div className="w-full bg-black/10 rounded-full h-1 overflow-hidden">
                      <div className="bg-red-500 h-1 transition-all duration-300" style={{ width: `${autoReplyProgress.total > 0 ? (autoReplyProgress.processed / autoReplyProgress.total) * 100 : 0}%` }}></div>
                    </div>
                  </div>
                )}

                {/* Chat Messages */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-4 lg:p-6 space-y-6 pt-20 lg:pt-6 pb-20">
                  {loadingComments ? (
                    <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-red-500" /></div>
                  ) : comments.length === 0 ? (
                    <div className="text-center text-slate-400 dark:text-gray-500 text-xs py-8">No comments on this video yet.</div>
                  ) : (
                    comments.map(comment => {
                      const username = String(comment.snippet?.topLevelComment?.snippet?.authorDisplayName || comment.authorDisplayName || "Unknown");
                      const text = comment.snippet?.topLevelComment?.snippet?.textDisplay || comment.text || "";
                      const ts = comment.snippet?.topLevelComment?.snippet?.publishedAt || comment.publishedAt || comment.createdAt || comment.created_time || comment.timestamp || new Date().toISOString();
                      // YouTube returns nested replies as `replies.comments`. The
                      // `replies.data` fallback keeps the view compatible with the
                      // normalized shapes returned by other social providers.
                      const rawReplies = comment.replies?.comments || comment.replies?.data;
                      const replies = Array.isArray(rawReplies) ? rawReplies : [];
                      const parentCommentId = comment.snippet?.topLevelComment?.id || comment.id;

                      return (
                        <div key={comment.id} className="flex flex-col gap-2">
                          {/* User Comment Bubble */}
                          <div className="flex gap-3">
                            <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0 overflow-hidden">
                              <span className="text-xs font-bold text-slate-500 dark:text-slate-300">{username.charAt(0).toUpperCase()}</span>
                            </div>
                            <div className="flex flex-col items-start max-w-[85%]">
                              <div className="flex items-baseline gap-2 mb-1">
                                <span className="font-bold text-xs text-slate-700 dark:text-gray-300">{username}</span>
                                <span className="text-[9px] text-slate-400">{new Date(ts).toLocaleTimeString()}</span>
                              </div>
                              <div 
                                onClick={() => setSelectedComment({id: parentCommentId, username: username})}
                                className={`px-4 py-2.5 rounded-2xl rounded-tl-sm text-sm cursor-pointer transition-colors shadow-sm whitespace-pre-wrap break-words ${
                                  selectedComment?.id === parentCommentId
                                    ? 'bg-blue-100 text-blue-900 border border-blue-200 dark:bg-blue-900/40 dark:text-blue-100 dark:border-blue-800' 
                                    : 'bg-slate-100 text-slate-800 dark:bg-white/5 dark:text-gray-200'
                                }`}
                              >
                                {text}
                              </div>
                            </div>
                          </div>

                          {/* Replies */}
                          {replies.map(reply => {
                            const rUser = reply.snippet?.authorDisplayName || reply.authorDisplayName || "Unknown";
                            const rText = reply.snippet?.textDisplay || reply.text || "";
                            const rTs = reply.snippet?.publishedAt || reply.publishedAt || reply.createdAt || reply.timestamp || new Date().toISOString();
                            return (
                              <div key={reply.id || reply.etag} className="flex gap-2 justify-end pl-12">
                                <CornerDownRight
                                  className="mt-6 h-4 w-4 shrink-0 text-red-400 dark:text-red-300"
                                  aria-label="Reply to comment"
                                />
                                <div className="flex flex-col items-end max-w-[85%]">
                                  <div className="flex items-baseline gap-2 mb-1">
                                    <span className="text-[9px] text-slate-400">{new Date(rTs).toLocaleTimeString()}</span>
                                    <span className="font-bold text-xs text-red-500">{rUser}</span>
                                  </div>
                                  <div className="px-4 py-2.5 rounded-2xl rounded-tr-sm text-sm bg-red-500 text-white shadow-sm whitespace-pre-wrap break-words">
                                    {rText}
                                  </div>
                                </div>
                                <div className="w-8 h-8 rounded-full bg-red-500 flex items-center justify-center shrink-0">
                                  <Youtube className="w-4 h-4 text-white" />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )
                    })
                  )}
                </div>

                {/* Fixed Composer Footer */}
                <div className="absolute bottom-0 left-0 right-0 p-3 bg-white/90 dark:bg-[#0b101e]/90 backdrop-blur-xl border-t border-slate-200 dark:border-white/5 shrink-0 z-20">
                  {selectedComment && (
                    <div className="flex items-center justify-between mb-2 px-1">
                      <span className="text-[11px] font-bold text-blue-500 flex items-center gap-1">
                        Replying to @{selectedComment.username}
                      </span>
                      <button onClick={() => setSelectedComment(null)} className="text-[10px] font-bold text-rose-500 hover:text-rose-600 bg-rose-50 dark:bg-rose-500/10 px-2 py-0.5 rounded-md">Cancel Reply</button>
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <div className="flex-1 bg-slate-100 dark:bg-black/20 border border-slate-200 dark:border-white/10 rounded-2xl px-4 py-1.5 focus-within:border-red-500 dark:focus-within:border-red-500 transition-colors">
                      <textarea
                        rows={1}
                        placeholder={selectedComment ? "Type a reply..." : "Comment on video..."}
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
                      className="w-10 h-10 shrink-0 bg-red-500 hover:bg-red-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white rounded-full flex items-center justify-center transition-all shadow-sm mb-1"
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

      {/* MOBILE LONG PRESS MENU */}
      {mobileMenuMedia && (
        <div className="fixed inset-0 z-[200] lg:hidden flex items-end justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setMobileMenuMedia(null)}>
          <div className="bg-white dark:bg-[#0f172a] w-full rounded-t-3xl p-5 flex flex-col gap-3 shadow-2xl translate-y-0 animate-slide-up" onClick={e => e.stopPropagation()}>
            <div className="w-12 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mb-2"></div>
            
            <div className="flex items-center gap-3 mb-2 px-1">
              <img 
                src={mobileMenuMedia.snippet?.thumbnails?.medium?.url || mobileMenuMedia.snippet?.thumbnails?.high?.url || 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22150%22%20height=%22150%22%20viewBox=%220%200%20150%20150%22%3E%3Crect%20width=%22150%22%20height=%22150%22%20rx=%2216%22%20fill=%22%23334155%22/%3E%3Cpath%20d=%22M48%2096l20-24%2016%2018%2012-14%2014%2020H48z%22%20fill=%22%2394a3b8%22/%3E%3Ccircle%20cx=%2258%22%20cy=%2258%22%20r=%2210%22%20fill=%22%2394a3b8%22/%3E%3C/svg%3E'} 
                className="w-10 h-10 object-cover rounded-xl shrink-0 bg-slate-100 dark:bg-black/40"
              />
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-slate-800 dark:text-gray-200 truncate">{mobileMenuMedia.snippet?.title || 'No title'}</h3>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Video Options</span>
              </div>
            </div>
            
            <button 
              onClick={() => {
                api.post(`/youtube/manual/auto-reply-post`, { accountId: selectedAccount._id, mediaId: mobileMenuMedia.id })
                  .then(() => toast.success('AI is replying in background!'))
                  .catch(() => toast.error('Failed to start AI'));
                setMobileMenuMedia(null);
              }}
              className="flex items-center gap-3 w-full p-4 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/5 font-bold text-slate-700 dark:text-gray-300 transition-colors"
            >
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center shrink-0">
                <Cpu className="w-5 h-5 text-red-500" />
              </div>
              AI Reply All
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
                Bot Auto-Reply
              </div>
              <div className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${selectedAccount.commentBotEnabled ? 'bg-red-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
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
