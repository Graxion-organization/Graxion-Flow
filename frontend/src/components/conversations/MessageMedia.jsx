import React, { useEffect, useState, useCallback } from 'react';
import {
  FileText,
  Download,
  MapPin,
  User,
  Mic,
  Volume2,
  RefreshCw,
  Film,
  Image as ImageIcon,
  Sparkles,
  ExternalLink,
  AlertCircle,
  Loader2,
  Maximize2,
} from 'lucide-react';
import { conversationAPI } from '../../services/api';

// In-memory LRU-like cache so polling/socket updates never re-download blobs
const MAX_CACHE_ENTRIES = 180;
const mediaBlobCache = new Map();

function setCachedBlob(key, entry) {
  if (mediaBlobCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = mediaBlobCache.keys().next().value;
    const oldest = mediaBlobCache.get(oldestKey);
    if (oldest?.objectUrl) {
      URL.revokeObjectURL(oldest.objectUrl);
    }
    mediaBlobCache.delete(oldestKey);
  }
  mediaBlobCache.set(key, entry);
}

export function isSafeDisplayUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

function isMetaProtectedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host.endsWith('.fbsbx.com') ||
      host === 'graph.facebook.com' ||
      host.endsWith('.whatsapp.net')
    );
  } catch {
    return false;
  }
}

/**
 * Normalizes both newly structured and legacy MongoDB message.media payloads.
 */
export function normalizeMessageMedia(msg) {
  if (!msg) return null;
  const raw = msg.media || {};
  const msgType = msg.type || raw.type || 'text';

  const mediaTypes = ['image', 'sticker', 'audio', 'video', 'document', 'location', 'contacts', 'reaction'];
  if (!mediaTypes.includes(msgType) && !raw.url && !raw.audioUrl && !raw.id && !raw.audioId && !raw.imageId && !raw.stickerId && !raw.videoId && !raw.documentId) {
    return null;
  }

  const mediaId =
    raw.id ||
    raw.imageId ||
    raw.stickerId ||
    raw.audioId ||
    raw.videoId ||
    raw.documentId ||
    null;

  const candidateUrl = raw.url || raw.audioUrl || null;
  const directUrl =
    candidateUrl && isSafeDisplayUrl(candidateUrl) && !isMetaProtectedUrl(candidateUrl)
      ? candidateUrl
      : null;

  const mimeType = (raw.mimeType || raw.mime_type || '').toLowerCase() || null;
  const isGif =
    Boolean(raw.isGif) ||
    mimeType === 'image/gif' ||
    (directUrl ? /\.gif(\?.*)?$/i.test(directUrl) : false);

  const isSticker =
    msgType === 'sticker' ||
    raw.type === 'sticker' ||
    Boolean(raw.stickerId);

  const resolvedType = isSticker
    ? 'sticker'
    : msgType !== 'text'
      ? msgType
      : raw.type ||
        (raw.audioId || raw.audioUrl
          ? 'audio'
          : raw.videoId
            ? 'video'
            : raw.documentId
              ? 'document'
              : raw.imageId
                ? 'image'
                : 'text');

  return {
    type: resolvedType,
    id: mediaId,
    directUrl,
    mimeType,
    filename: raw.filename || null,
    caption: raw.caption || null,
    isVoice: Boolean(raw.isVoice || raw.voice),
    isAnimated: Boolean(raw.isAnimated || raw.animated),
    isGif,
    location: raw.location || raw.data || null,
    contacts: Array.isArray(raw.contacts) ? raw.contacts : null,
    reaction: raw.reaction || null,
  };
}

const PLACEHOLDER_CONTENT_REGEX = /^\[(image|sticker|animated sticker|audio|voice note|gif|video|document|media|location|contact|reaction)(\s*:\s*.*|\s+(received|sent|shared|removed))?\]$/i;

export function shouldHidePlaceholderContent(msg) {
  const media = normalizeMessageMedia(msg);
  if (!media) return false;
  if (media.type === 'reaction' || media.type === 'location' || media.type === 'contacts') {
    return true;
  }
  const content = String(msg?.content || '').trim();
  if (!content) return true;
  if (PLACEHOLDER_CONTENT_REGEX.test(content)) return true;
  if (media.type === 'sticker' && /^\[.*sticker.*\]$/i.test(content)) return true;
  return false;
}

export function isBorderlessMediaMessage(msg) {
  const media = normalizeMessageMedia(msg);
  if (!media) return false;
  return media.type === 'sticker' && shouldHidePlaceholderContent(msg);
}

export function getMediaPreviewLabel(msg) {
  const media = normalizeMessageMedia(msg);
  if (!media) return msg?.content || '';
  if (media.type === 'sticker') return 'Sticker';
  if (media.isGif) return 'GIF';
  if (media.type === 'image') return media.caption || 'Photo';
  if (media.type === 'audio') return media.isVoice ? 'Voice message' : 'Audio';
  if (media.type === 'video') return media.caption || 'Video';
  if (media.type === 'document') return media.filename || 'Document';
  if (media.type === 'location') return media.location?.name || 'Location';
  if (media.type === 'contacts') return 'Contact';
  if (media.type === 'reaction') return media.reaction?.emoji ? `Reacted ${media.reaction.emoji}` : 'Reaction';
  return msg?.content || '';
}

export default function MessageMedia({
  msg,
  conversationId,
  isBot,
  onOpenLightbox,
}) {
  const media = normalizeMessageMedia(msg);
  const cacheKey = conversationId && media?.id ? `${conversationId}:${media.id}` : null;

  const [resolvedUrl, setResolvedUrl] = useState(() => {
    if (!media) return null;
    if (media.directUrl) return media.directUrl;
    if (cacheKey && mediaBlobCache.has(cacheKey)) {
      return mediaBlobCache.get(cacheKey).objectUrl;
    }
    return null;
  });

  const [resolvedMime, setResolvedMime] = useState(() => {
    if (!media) return null;
    if (media.mimeType) return media.mimeType;
    if (cacheKey && mediaBlobCache.has(cacheKey)) {
      return mediaBlobCache.get(cacheKey).mimeType;
    }
    return null;
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [forceProxy, setForceProxy] = useState(false);

  const needsProxyFetch = Boolean(
    media &&
      ['image', 'sticker', 'audio', 'video', 'document'].includes(media.type) &&
      (!media.directUrl || forceProxy) &&
      media.id &&
      conversationId
  );

  const fetchViaProxy = useCallback(async () => {
    if (!needsProxyFetch || !cacheKey) return;
    if (mediaBlobCache.has(cacheKey)) {
      const cached = mediaBlobCache.get(cacheKey);
      setResolvedUrl(cached.objectUrl);
      if (cached.mimeType) setResolvedMime(cached.mimeType);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await conversationAPI.getMediaBlob(conversationId, media.id);
      const blob = res.data;
      const mime = (blob?.type || res.headers?.['content-type'] || media.mimeType || '').split(';')[0].trim().toLowerCase();
      const objectUrl = URL.createObjectURL(blob);
      setCachedBlob(cacheKey, { objectUrl, mimeType: mime });
      setResolvedUrl(objectUrl);
      if (mime) setResolvedMime(mime);
    } catch (err) {
      const status = err?.response?.status;
      setError(
        status === 404
          ? 'Media expired or unavailable'
          : 'Unable to load media'
      );
    } finally {
      setLoading(false);
    }
  }, [needsProxyFetch, cacheKey, conversationId, media?.id, media?.mimeType]);

  const handleElementError = useCallback(() => {
    if (!forceProxy && media?.id && conversationId) {
      setForceProxy(true);
    } else {
      setError('Unable to load media');
    }
  }, [forceProxy, media?.id, conversationId]);

  useEffect(() => {
    if (!media) return;
    if (media.directUrl && !forceProxy) {
      setResolvedUrl(media.directUrl);
      setResolvedMime(media.mimeType);
      setError(null);
      return;
    }
    if (needsProxyFetch) {
      fetchViaProxy();
    }
  }, [media?.directUrl, media?.id, forceProxy, needsProxyFetch, retryCount, fetchViaProxy]);

  if (!media) return null;

  // --- Non-binary structured types ---
  if (media.type === 'reaction') {
    const emoji = media.reaction?.emoji;
    return (
      <div className="flex items-center gap-2 py-0.5">
        <span className="text-2xl leading-none">{emoji || '👍'}</span>
        <span className={`text-xs ${isBot ? 'text-white/80' : 'text-gray-500 dark:text-slate-400'}`}>
          {emoji ? 'Reacted to a message' : 'Removed reaction'}
        </span>
      </div>
    );
  }

  if (media.type === 'location' && media.location) {
    const lat = Number(media.location.latitude);
    const lng = Number(media.location.longitude);
    const validCoords = Number.isFinite(lat) && Number.isFinite(lng);
    const mapHref = validCoords
      ? `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`
      : null;

    return (
      <div
        className={`rounded-xl p-3 mb-1.5 border flex items-start gap-3 min-w-[210px] ${
          isBot
            ? 'bg-black/15 border-white/20 text-white'
            : 'bg-white/80 dark:bg-slate-900/60 border-gray-200 dark:border-white/10 text-gray-800 dark:text-slate-100'
        }`}
      >
        <div className={`p-2 rounded-lg shrink-0 ${isBot ? 'bg-white/20' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'}`}>
          <MapPin size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold truncate">
            {media.location.name || 'Shared Location'}
          </div>
          {media.location.address && (
            <div className={`text-[11px] mt-0.5 line-clamp-2 ${isBot ? 'text-white/80' : 'text-gray-500 dark:text-slate-400'}`}>
              {media.location.address}
            </div>
          )}
          {validCoords && (
            <a
              href={mapHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 text-[11px] font-semibold mt-1.5 underline underline-offset-2 ${
                isBot ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              Open in Google Maps <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (media.type === 'contacts' && media.contacts?.length) {
    return (
      <div className="space-y-1.5 mb-1.5 min-w-[210px]">
        {media.contacts.slice(0, 3).map((contact, idx) => {
          const name =
            contact?.name?.formatted_name ||
            [contact?.name?.first_name, contact?.name?.last_name].filter(Boolean).join(' ') ||
            'Shared Contact';
          const phone = contact?.phones?.[0]?.phone || contact?.phones?.[0]?.wa_id || '';
          return (
            <div
              key={idx}
              className={`rounded-xl p-2.5 border flex items-center gap-2.5 ${
                isBot
                  ? 'bg-black/15 border-white/20 text-white'
                  : 'bg-white/80 dark:bg-slate-900/60 border-gray-200 dark:border-white/10 text-gray-800 dark:text-slate-100'
              }`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${isBot ? 'bg-white/20' : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'}`}>
                <User size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate">{name}</div>
                {phone && (
                  <div className={`text-[11px] truncate ${isBot ? 'text-white/80' : 'text-gray-500 dark:text-slate-400'}`}>
                    {phone}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // --- Binary media loading / error fallbacks ---
  if (loading) {
    const isSquare = media.type === 'sticker';
    return (
      <div
        className={`rounded-xl flex items-center justify-center gap-2 mb-1.5 ${
          isSquare ? 'w-36 h-36' : media.type === 'audio' ? 'w-60 h-12' : 'w-56 h-40'
        } ${isBot ? 'bg-black/15 text-white/80' : 'bg-gray-200/70 dark:bg-slate-700/60 text-gray-500 dark:text-slate-300'}`}
      >
        <Loader2 size={18} className="animate-spin" />
        <span className="text-xs font-medium capitalize">Loading {media.isGif ? 'GIF' : media.type}...</span>
      </div>
    );
  }

  if (error || !resolvedUrl) {
    const labelMap = {
      sticker: 'Sticker',
      audio: media.isVoice ? 'Voice note' : 'Audio',
      video: media.isGif ? 'GIF' : 'Video',
      image: media.isGif ? 'GIF' : 'Image',
      document: media.filename || 'Document',
    };
    const IconComp =
      media.type === 'audio'
        ? Mic
        : media.type === 'video'
          ? Film
          : media.type === 'sticker'
            ? Sparkles
            : media.type === 'document'
              ? FileText
              : ImageIcon;

    return (
      <div
        className={`rounded-xl px-3 py-2.5 mb-1.5 border flex items-center gap-2.5 min-w-[200px] ${
          isBot
            ? 'bg-black/15 border-white/20 text-white'
            : 'bg-white/70 dark:bg-slate-900/60 border-gray-200 dark:border-white/10 text-gray-700 dark:text-slate-200'
        }`}
      >
        <IconComp size={16} className="shrink-0 opacity-80" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold truncate">{labelMap[media.type] || 'Media'}</div>
          <div className={`text-[11px] flex items-center gap-1 ${isBot ? 'text-white/75' : 'text-gray-500 dark:text-slate-400'}`}>
            <AlertCircle size={11} />
            <span>{error || 'Preview unavailable'}</span>
          </div>
        </div>
        {needsProxyFetch && (
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className={`p-1.5 rounded-lg transition-colors ${
              isBot ? 'hover:bg-white/20 text-white' : 'hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-600 dark:text-slate-300'
            }`}
            title="Retry loading media"
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>
    );
  }

  // --- STICKER (Static or Animated WebP) ---
  if (media.type === 'sticker') {
    return (
      <div className="relative group/media inline-block mb-1">
        <button
          type="button"
          onClick={() =>
            onOpenLightbox?.({
              url: resolvedUrl,
              type: 'image',
              title: media.isAnimated ? 'Animated Sticker' : 'Sticker',
              filename: 'sticker.webp',
            })
          }
          className="block focus:outline-none"
          title="View sticker"
        >
          <img
            src={resolvedUrl}
            alt="WhatsApp Sticker"
            loading="lazy"
            onError={handleElementError}
            className="w-36 h-36 sm:w-40 sm:h-40 object-contain drop-shadow-sm hover:scale-[1.03] transition-transform"
          />
        </button>
      </div>
    );
  }

  // --- GIF (Animated image/gif OR looping WhatsApp MP4 GIF) ---
  if (media.isGif || resolvedMime === 'image/gif') {
    const isVideoGif =
      media.type === 'video' ||
      (resolvedMime && resolvedMime.startsWith('video/')) ||
      /\.mp4(\?.*)?$/i.test(resolvedUrl);

    return (
      <div className="relative group/media mb-1.5 overflow-hidden rounded-xl max-w-[260px] bg-black/10">
        {isVideoGif ? (
          <video
            src={resolvedUrl}
            autoPlay
            loop
            muted
            playsInline
            onError={handleElementError}
            onClick={() =>
              onOpenLightbox?.({
                url: resolvedUrl,
                type: 'video',
                isGif: true,
                title: 'GIF',
                filename: media.filename || 'animation.mp4',
              })
            }
            className="w-full max-h-[280px] object-cover rounded-xl cursor-pointer"
          />
        ) : (
          <img
            src={resolvedUrl}
            alt="GIF"
            loading="lazy"
            onError={handleElementError}
            onClick={() =>
              onOpenLightbox?.({
                url: resolvedUrl,
                type: 'image',
                title: 'GIF',
                filename: media.filename || 'animation.gif',
              })
            }
            className="w-full max-h-[280px] object-cover rounded-xl cursor-pointer"
          />
        )}
        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold tracking-wider uppercase backdrop-blur-sm pointer-events-none">
          GIF
        </span>
        <button
          type="button"
          onClick={() =>
            onOpenLightbox?.({
              url: resolvedUrl,
              type: isVideoGif ? 'video' : 'image',
              isGif: true,
              title: 'GIF',
              filename: media.filename || (isVideoGif ? 'animation.mp4' : 'animation.gif'),
            })
          }
          className="absolute top-2 right-2 opacity-0 group-hover/media:opacity-100 p-1.5 rounded-lg bg-black/60 text-white transition-opacity"
          title="Expand GIF"
        >
          <Maximize2 size={13} />
        </button>
      </div>
    );
  }

  // --- IMAGE ---
  if (media.type === 'image') {
    return (
      <div className="relative group/media mb-1.5 overflow-hidden rounded-xl max-w-[265px] bg-black/5">
        <img
          src={resolvedUrl}
          alt={media.caption || 'WhatsApp image'}
          loading="lazy"
          onError={handleElementError}
          onClick={() =>
            onOpenLightbox?.({
              url: resolvedUrl,
              type: 'image',
              title: media.caption || 'Image',
              filename: media.filename || 'image.jpg',
            })
          }
          className="w-full max-h-[300px] object-cover rounded-xl cursor-zoom-in hover:brightness-95 transition-all"
        />
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover/media:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() =>
              onOpenLightbox?.({
                url: resolvedUrl,
                type: 'image',
                title: media.caption || 'Image',
                filename: media.filename || 'image.jpg',
              })
            }
            className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80"
            title="View full size"
          >
            <Maximize2 size={13} />
          </button>
          <a
            href={resolvedUrl}
            download={media.filename || 'whatsapp-image.jpg'}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80"
            title="Download image"
          >
            <Download size={13} />
          </a>
        </div>
      </div>
    );
  }

  // --- AUDIO / VOICE NOTE ---
  if (media.type === 'audio') {
    const AudioIcon = media.isVoice ? Mic : Volume2;
    return (
      <div
        className={`rounded-xl p-2.5 mb-1.5 min-w-[240px] max-w-[300px] border ${
          isBot
            ? 'bg-black/15 border-white/20 text-white'
            : 'bg-white/80 dark:bg-slate-900/60 border-gray-200 dark:border-white/10 text-gray-800 dark:text-slate-100'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className={`p-1 rounded-full ${isBot ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'}`}>
              <AudioIcon size={13} />
            </div>
            <span className="text-[11px] font-semibold truncate">
              {media.isVoice ? 'Voice Note' : 'Audio Message'}
            </span>
          </div>
          <a
            href={resolvedUrl}
            download={media.filename || 'whatsapp-audio.ogg'}
            target="_blank"
            rel="noopener noreferrer"
            className={`p-1 rounded-md transition-colors ${
              isBot ? 'hover:bg-white/20 text-white/90' : 'hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-500 dark:text-slate-400'
            }`}
            title="Download audio"
          >
            <Download size={13} />
          </a>
        </div>
        <audio
          controls
          preload="metadata"
          src={resolvedUrl}
          onError={handleElementError}
          className="w-full h-9 rounded-lg"
        />
      </div>
    );
  }

  // --- VIDEO ---
  if (media.type === 'video') {
    return (
      <div className="relative group/media mb-1.5 overflow-hidden rounded-xl max-w-[280px] bg-black/90">
        <video
          src={resolvedUrl}
          controls
          playsInline
          preload="metadata"
          onError={handleElementError}
          className="w-full max-h-[300px] rounded-xl"
        />
        <button
          type="button"
          onClick={() =>
            onOpenLightbox?.({
              url: resolvedUrl,
              type: 'video',
              title: media.caption || 'Video',
              filename: media.filename || 'video.mp4',
            })
          }
          className="absolute top-2 right-2 opacity-0 group-hover/media:opacity-100 p-1.5 rounded-lg bg-black/65 text-white transition-opacity"
          title="Open video in fullscreen"
        >
          <Maximize2 size={13} />
        </button>
      </div>
    );
  }

  // --- DOCUMENT ---
  if (media.type === 'document') {
    const extBadge = (media.filename?.split('.').pop() || resolvedMime?.split('/').pop() || 'FILE')
      .toUpperCase()
      .slice(0, 5);
    return (
      <div
        className={`rounded-xl p-3 mb-1.5 border flex items-center gap-3 min-w-[220px] max-w-[280px] ${
          isBot
            ? 'bg-black/15 border-white/20 text-white'
            : 'bg-white/80 dark:bg-slate-900/60 border-gray-200 dark:border-white/10 text-gray-800 dark:text-slate-100'
        }`}
      >
        <div className={`w-10 h-10 rounded-lg flex flex-col items-center justify-center shrink-0 ${isBot ? 'bg-white/20' : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'}`}>
          <FileText size={16} />
          <span className="text-[8px] font-extrabold leading-none mt-0.5">{extBadge}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold truncate">
            {media.filename || 'Document'}
          </div>
          <div className={`text-[11px] truncate ${isBot ? 'text-white/75' : 'text-gray-500 dark:text-slate-400'}`}>
            {resolvedMime || 'Attachment'}
          </div>
        </div>
        <a
          href={resolvedUrl}
          download={media.filename || 'document'}
          target="_blank"
          rel="noopener noreferrer"
          className={`p-2 rounded-lg transition-colors shrink-0 ${
            isBot ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200'
          }`}
          title="Download document"
        >
          <Download size={15} />
        </a>
      </div>
    );
  }

  return null;
}
