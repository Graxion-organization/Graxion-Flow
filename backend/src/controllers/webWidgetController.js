const fs = require('fs');
const mongoose = require('mongoose');
const WebWidget = require('../models/WebWidget');
const Agent = require('../models/Agent');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const AIService = require('../services/aiService');
const CloudinaryService = require('../services/cloudinaryService');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { emitToUser } = require('../utils/socket');
const SystemSetting = require('../models/SystemSetting');

const PUBLIC_KEY_REGEX = /^gw_[a-f0-9]{32}$/;
const VISITOR_ID_REGEX = /^wv_[a-zA-Z0-9_-]{12,64}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_ICON_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const MAX_ICON_BYTES = 2 * 1024 * 1024; // 2MB
const ALLOWED_POSITIONS = new Set(['bottom-right', 'bottom-left', 'top-right', 'top-left']);
const ALLOWED_BUTTON_SIZES = new Set(['sm', 'md', 'lg', 'custom']);

const clampInt = (raw, min, max, fallback) => {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
};

const hasValidImageSignature = (filePath) => {
  try {
    if (!filePath) return false;
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (bytesRead < 4) return false;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
    const isWebp =
      bytesRead >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP';
    return isPng || isJpeg || isGif || isWebp;
  } catch {
    return false;
  }
};

const sanitizeIconUrl = (raw) => {
  if (!raw) return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
};

const sanitizeDomains = (rawDomains) => {
  const input = Array.isArray(rawDomains)
    ? rawDomains
    : typeof rawDomains === 'string'
      ? rawDomains.split(/[\n,]+/)
      : [];
  const cleaned = input.map((d) => WebWidget.normalizeDomainEntry(d)).filter(Boolean);
  return Array.from(new Set(cleaned)).slice(0, 20);
};

const sanitizeQuickPrompts = (rawPrompts) => {
  const input = Array.isArray(rawPrompts)
    ? rawPrompts
    : typeof rawPrompts === 'string'
      ? rawPrompts.split('\n')
      : [];
  return input
    .map((p) => String(p || '').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 5);
};

const resolveRequestOrigin = (req) => req.headers.origin || req.headers.referer || '';

const setPublicWidgetCors = (req, res, allowed) => {
  const origin = req.headers.origin;
  if (allowed && origin && typeof origin === 'string') {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    // Never send Access-Control-Allow-Credentials on public cross-origin widget APIs
  }
};

// ──────────────────────────────────────────────────────────────
// Authenticated Organization Management Endpoints
// ──────────────────────────────────────────────────────────────

exports.listWidgets = async (req, res, next) => {
  try {
    const widgets = await WebWidget.find({ organization: req.organization._id })
      .populate('agent', 'name model aiProvider isActive')
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ status: 'success', data: { widgets } });
  } catch (err) {
    next(err);
  }
};

exports.createWidget = async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 60) {
      return next(new AppError('Widget name must be between 2 and 60 characters.', 400));
    }

    const iconUrl = sanitizeIconUrl(body.iconUrl);
    if (iconUrl === null) {
      return next(new AppError('Icon URL must be a valid http:// or https:// image URL.', 400));
    }

    const brandColor = body.brandColor ? String(body.brandColor).trim() : '#FF6A00';
    if (!HEX_COLOR_REGEX.test(brandColor)) {
      return next(new AppError('Brand color must be a valid 6-digit hex code (e.g. #FF6A00).', 400));
    }

    const position = ALLOWED_POSITIONS.has(body.position) ? body.position : 'bottom-right';
    const buttonSize = ALLOWED_BUTTON_SIZES.has(body.buttonSize) ? body.buttonSize : 'md';
    const customButtonSize = clampInt(body.customButtonSize, 36, 96, 56);
    const panelWidth = clampInt(body.panelWidth, 280, 520, 360);
    const panelHeight = clampInt(body.panelHeight, 340, 760, 520);
    const offsetX = clampInt(body.offsetX, 0, 200, 20);
    const offsetY = clampInt(body.offsetY, 0, 200, 20);
    const showPoweredBy = body.showPoweredBy !== undefined ? Boolean(body.showPoweredBy) : true;

    let agentId = null;
    if (body.agent) {
      if (!mongoose.Types.ObjectId.isValid(body.agent)) {
        return next(new AppError('Invalid agent ID.', 400));
      }
      const agent = await Agent.findOne({ _id: body.agent, organization: req.organization._id }).select('_id');
      if (!agent) {
        return next(new AppError('Selected AI Agent not found in this workspace.', 404));
      }
      agentId = agent._id;
    }

    const widget = await WebWidget.create({
      user: req.user._id,
      organization: req.organization._id,
      agent: agentId,
      publicKey: WebWidget.generatePublicKey(),
      name,
      botName: String(body.botName || name).trim().slice(0, 40),
      welcomeMessage: String(body.welcomeMessage || 'Hi! Looking for a product or help with an order? Ask me anything.')
        .trim()
        .slice(0, 400),
      placeholder: String(body.placeholder || 'Type your message...').trim().slice(0, 80),
      iconUrl,
      brandColor,
      position,
      buttonSize,
      customButtonSize,
      panelWidth,
      panelHeight,
      offsetX,
      offsetY,
      showPoweredBy,
      quickPrompts:
        body.quickPrompts !== undefined
          ? sanitizeQuickPrompts(body.quickPrompts)
          : ['Track my order', 'Show best sellers', 'Shipping & returns'],
      allowedDomains: sanitizeDomains(body.allowedDomains),
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    });

    const populated = await WebWidget.findById(widget._id)
      .populate('agent', 'name model aiProvider isActive')
      .lean();

    res.status(201).json({ status: 'success', data: { widget: populated } });
  } catch (err) {
    next(err);
  }
};

exports.updateWidget = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid widget ID.', 400));
    }

    const widget = await WebWidget.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!widget) {
      return next(new AppError('Widget not found.', 404));
    }

    const body = req.body || {};
    const updates = {};

    if (body.name !== undefined) {
      const cleanName = String(body.name || '').trim();
      if (cleanName.length < 2 || cleanName.length > 60) {
        return next(new AppError('Widget name must be between 2 and 60 characters.', 400));
      }
      updates.name = cleanName;
    }
    if (body.botName !== undefined) {
      updates.botName = String(body.botName || '').trim().slice(0, 40) || 'Store Assistant';
    }
    if (body.welcomeMessage !== undefined) {
      updates.welcomeMessage = String(body.welcomeMessage || '').trim().slice(0, 400);
    }
    if (body.placeholder !== undefined) {
      updates.placeholder = String(body.placeholder || '').trim().slice(0, 80) || 'Type your message...';
    }
    if (body.iconUrl !== undefined) {
      const safeUrl = sanitizeIconUrl(body.iconUrl);
      if (safeUrl === null) {
        return next(new AppError('Icon URL must be a valid http:// or https:// URL.', 400));
      }
      updates.iconUrl = safeUrl;
    }
    if (body.brandColor !== undefined) {
      const cleanColor = String(body.brandColor || '').trim();
      if (!HEX_COLOR_REGEX.test(cleanColor)) {
        return next(new AppError('Brand color must be a valid 6-digit hex code.', 400));
      }
      updates.brandColor = cleanColor;
    }
    if (body.position !== undefined) {
      if (!ALLOWED_POSITIONS.has(body.position)) {
        return next(new AppError('Invalid widget position.', 400));
      }
      updates.position = body.position;
    }
    if (body.buttonSize !== undefined) {
      if (!ALLOWED_BUTTON_SIZES.has(body.buttonSize)) {
        return next(new AppError('Invalid button size.', 400));
      }
      updates.buttonSize = body.buttonSize;
    }
    if (body.customButtonSize !== undefined) {
      updates.customButtonSize = clampInt(body.customButtonSize, 36, 96, 56);
    }
    if (body.panelWidth !== undefined) {
      updates.panelWidth = clampInt(body.panelWidth, 280, 520, 360);
    }
    if (body.panelHeight !== undefined) {
      updates.panelHeight = clampInt(body.panelHeight, 340, 760, 520);
    }
    if (body.offsetX !== undefined) {
      updates.offsetX = clampInt(body.offsetX, 0, 200, 20);
    }
    if (body.offsetY !== undefined) {
      updates.offsetY = clampInt(body.offsetY, 0, 200, 20);
    }
    if (body.showPoweredBy !== undefined) {
      updates.showPoweredBy = Boolean(body.showPoweredBy);
    }
    if (body.quickPrompts !== undefined) {
      updates.quickPrompts = sanitizeQuickPrompts(body.quickPrompts);
    }
    if (body.allowedDomains !== undefined) {
      updates.allowedDomains = sanitizeDomains(body.allowedDomains);
    }
    if (body.isActive !== undefined) {
      updates.isActive = Boolean(body.isActive);
    }
    if (body.agent !== undefined) {
      if (!body.agent) {
        updates.agent = null;
      } else {
        if (!mongoose.Types.ObjectId.isValid(body.agent)) {
          return next(new AppError('Invalid agent ID.', 400));
        }
        const agent = await Agent.findOne({ _id: body.agent, organization: req.organization._id }).select('_id');
        if (!agent) {
          return next(new AppError('Selected AI Agent not found in this workspace.', 404));
        }
        updates.agent = agent._id;
      }
    }

    if (Object.keys(updates).length === 0) {
      return next(new AppError('No valid fields provided to update.', 400));
    }

    const updated = await WebWidget.findOneAndUpdate(
      { _id: widget._id, organization: req.organization._id },
      { $set: updates },
      { new: true, runValidators: true }
    )
      .populate('agent', 'name model aiProvider isActive')
      .lean();

    res.status(200).json({ status: 'success', data: { widget: updated } });
  } catch (err) {
    next(err);
  }
};

exports.rotateWidgetKey = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid widget ID.', 400));
    }

    const widget = await WebWidget.findOneAndUpdate(
      { _id: req.params.id, organization: req.organization._id },
      { $set: { publicKey: WebWidget.generatePublicKey() } },
      { new: true }
    )
      .populate('agent', 'name model aiProvider isActive')
      .lean();

    if (!widget) {
      return next(new AppError('Widget not found.', 404));
    }

    res.status(200).json({ status: 'success', data: { widget } });
  } catch (err) {
    next(err);
  }
};

exports.uploadWidgetIcon = async (req, res, next) => {
  const iconFile = req.files?.icon;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid widget ID.', 400));
    }

    const widget = await WebWidget.findOne({ _id: req.params.id, organization: req.organization._id });
    if (!widget) {
      return next(new AppError('Widget not found.', 404));
    }

    if (!iconFile) {
      return next(new AppError('Please select an image file to upload.', 400));
    }
    if (!ALLOWED_ICON_MIMES.has(String(iconFile.mimetype || '').toLowerCase())) {
      return next(new AppError('Only PNG, JPG, WebP, or GIF icons are allowed (SVG is blocked for security).', 400));
    }
    if (iconFile.size > MAX_ICON_BYTES) {
      return next(new AppError('Icon image must be 2 MB or smaller.', 400));
    }
    if (!hasValidImageSignature(iconFile.tempFilePath)) {
      return next(new AppError('Uploaded file is not a valid PNG, JPG, WebP, or GIF image.', 400));
    }
    if (!CloudinaryService.isConfigured()) {
      return next(new AppError('Image upload service is not configured. Please paste an HTTPS icon URL instead.', 503));
    }

    const uploaded = await CloudinaryService.upload(iconFile.tempFilePath, {
      resource_type: 'image',
      folder: 'graxion_widget_icons',
      transformation: [{ width: 256, height: 256, crop: 'limit', quality: 'auto' }],
    });

    const previousPublicId = widget.iconPublicId;
    widget.iconUrl = uploaded.url;
    widget.iconPublicId = uploaded.publicId;
    await widget.save();

    if (previousPublicId && previousPublicId !== uploaded.publicId) {
      CloudinaryService.deleteAsset(previousPublicId, 'image').catch(() => {});
    }

    res.status(200).json({ status: 'success', data: { iconUrl: uploaded.url, widget } });
  } catch (err) {
    next(err);
  } finally {
    if (iconFile?.tempFilePath) {
      fs.unlink(iconFile.tempFilePath, () => {});
    }
  }
};

exports.deleteWidget = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return next(new AppError('Invalid widget ID.', 400));
    }

    const widget = await WebWidget.findOneAndDelete({
      _id: req.params.id,
      organization: req.organization._id,
    });
    if (!widget) {
      return next(new AppError('Widget not found.', 404));
    }

    if (widget.iconPublicId && CloudinaryService.isConfigured()) {
      CloudinaryService.deleteAsset(widget.iconPublicId, 'image').catch(() => {});
    }

    res.status(200).json({ status: 'success', message: 'Widget deleted.' });
  } catch (err) {
    next(err);
  }
};

// ──────────────────────────────────────────────────────────────
// Public Cross-Origin Embed Endpoints (Domain-Locked + Rate-Limited)
// ──────────────────────────────────────────────────────────────

exports.handlePublicOptions = async (req, res) => {
  const publicKey = String(req.params.publicKey || '').trim();
  if (!PUBLIC_KEY_REGEX.test(publicKey)) {
    return res.status(204).end();
  }
  const widget = await WebWidget.findOne({ publicKey, isActive: true }).select('allowedDomains').lean().catch(() => null);
  if (!widget || !WebWidget.prototype.isOriginAllowed.call(widget, resolveRequestOrigin(req))) {
    return res.status(403).end();
  }
  setPublicWidgetCors(req, res, true);
  return res.status(204).end();
};

exports.getPublicConfig = async (req, res) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    if (!PUBLIC_KEY_REGEX.test(publicKey)) {
      return res.status(404).json({ status: 'error', message: 'Widget not found.' });
    }

    const widget = await WebWidget.findOne({ publicKey, isActive: true })
      .select(
        'publicKey botName welcomeMessage placeholder iconUrl brandColor position buttonSize customButtonSize panelWidth panelHeight offsetX offsetY showPoweredBy quickPrompts allowedDomains isActive'
      )
      .lean();

    if (!widget) {
      return res.status(404).json({ status: 'error', message: 'Widget not found or inactive.' });
    }

    const origin = resolveRequestOrigin(req);
    const allowed = WebWidget.prototype.isOriginAllowed.call(widget, origin);
    if (!allowed) {
      logger.warn(`[WebWidget] Blocked config request from unauthorized origin "${origin}" for key ${publicKey}`);
      return res.status(403).json({ status: 'error', message: 'This domain is not authorized to use this widget.' });
    }

    let brandingLogoUrl = '';
    try {
      const logoSetting = await SystemSetting.findOne({ key: 'branding_logo_url' }).select('value').lean();
      brandingLogoUrl = sanitizeIconUrl(logoSetting?.value) || '';
    } catch {
      brandingLogoUrl = '';
    }

    setPublicWidgetCors(req, res, true);
    res.setHeader('Cache-Control', 'no-store');

    return res.status(200).json({
      status: 'success',
      data: {
        botName: widget.botName,
        welcomeMessage: widget.welcomeMessage,
        placeholder: widget.placeholder,
        iconUrl: sanitizeIconUrl(widget.iconUrl) || '',
        brandColor: HEX_COLOR_REGEX.test(widget.brandColor) ? widget.brandColor : '#FF6A00',
        position: ALLOWED_POSITIONS.has(widget.position) ? widget.position : 'bottom-right',
        buttonSize: ALLOWED_BUTTON_SIZES.has(widget.buttonSize) ? widget.buttonSize : 'md',
        customButtonSize: clampInt(widget.customButtonSize, 36, 96, 56),
        panelWidth: clampInt(widget.panelWidth, 280, 520, 360),
        panelHeight: clampInt(widget.panelHeight, 340, 760, 520),
        offsetX: clampInt(widget.offsetX, 0, 200, 20),
        offsetY: clampInt(widget.offsetY, 0, 200, 20),
        showPoweredBy: widget.showPoweredBy !== false,
        brandingLogoUrl,
        quickPrompts: Array.isArray(widget.quickPrompts) ? widget.quickPrompts.slice(0, 5) : [],
      },
    });
  } catch (err) {
    logger.error(`[WebWidget] getPublicConfig error: ${err.message}`);
    return res.status(500).json({ status: 'error', message: 'Unable to load widget configuration.' });
  }
};

exports.getPublicHistory = async (req, res) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    const visitorId = String(req.query.visitorId || '').trim();

    if (!PUBLIC_KEY_REGEX.test(publicKey) || !VISITOR_ID_REGEX.test(visitorId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid widget key or visitor session.' });
    }

    const widget = await WebWidget.findOne({ publicKey, isActive: true })
      .select('_id organization allowedDomains')
      .lean();
    if (!widget) {
      return res.status(404).json({ status: 'error', message: 'Widget not found.' });
    }

    const origin = resolveRequestOrigin(req);
    if (!WebWidget.prototype.isOriginAllowed.call(widget, origin)) {
      return res.status(403).json({ status: 'error', message: 'Unauthorized domain.' });
    }

    setPublicWidgetCors(req, res, true);
    res.setHeader('Cache-Control', 'no-store');

    const conversation = await Conversation.findOne({
      organization: widget.organization,
      webWidget: widget._id,
      platform: 'web',
      customerVisitorId: visitorId,
    })
      .sort({ createdAt: -1 })
      .select('_id status')
      .lean();

    if (!conversation) {
      return res.status(200).json({ status: 'success', data: { messages: [] } });
    }

    const rawMessages = await Message.find({
      conversationId: conversation._id,
      role: { $in: ['user', 'assistant'] },
    })
      .sort({ timestamp: -1 })
      .limit(30)
      .select('role content timestamp')
      .lean();

    return res.status(200).json({
      status: 'success',
      data: {
        status: conversation.status,
        messages: rawMessages.reverse().map((m) => ({
          role: m.role,
          content: m.content,
          timestamp: m.timestamp,
        })),
      },
    });
  } catch (err) {
    logger.error(`[WebWidget] getPublicHistory error: ${err.message}`);
    return res.status(500).json({ status: 'error', message: 'Unable to load chat history.' });
  }
};

exports.postPublicMessage = async (req, res) => {
  try {
    const publicKey = String(req.params.publicKey || '').trim();
    if (!PUBLIC_KEY_REGEX.test(publicKey)) {
      return res.status(404).json({ status: 'error', message: 'Widget not found.' });
    }

    const body = req.body || {};
    const visitorId = String(body.visitorId || '').trim();
    const messageText = String(body.message || '').trim();
    const customerName = String(body.customerName || '').trim().slice(0, 50);

    if (!VISITOR_ID_REGEX.test(visitorId)) {
      return res.status(400).json({ status: 'error', message: 'Invalid visitor session.' });
    }
    if (!messageText || messageText.length > 1000) {
      return res.status(400).json({ status: 'error', message: 'Message must be between 1 and 1000 characters.' });
    }

    const widget = await WebWidget.findOne({ publicKey, isActive: true });
    if (!widget) {
      return res.status(404).json({ status: 'error', message: 'Widget not found or inactive.' });
    }

    const origin = resolveRequestOrigin(req);
    if (!widget.isOriginAllowed(origin)) {
      logger.warn(`[WebWidget] Blocked message from unauthorized origin "${origin}" for key ${publicKey}`);
      return res.status(403).json({ status: 'error', message: 'This domain is not authorized to use this widget.' });
    }

    setPublicWidgetCors(req, res, true);

    // Resolve linked agent (or fallback org default)
    let agent = null;
    if (widget.agent) {
      agent = await Agent.findOne({ _id: widget.agent, organization: widget.organization, isActive: true });
    }
    if (!agent) {
      agent = await Agent.findOne({ organization: widget.organization, isActive: true }).sort({ isDefault: -1, createdAt: 1 });
    }

    // Find or create conversation for this visitor inside the Live Inbox
    let isNewConversation = false;
    let conversation = await Conversation.findOne({
      organization: widget.organization,
      webWidget: widget._id,
      platform: 'web',
      customerVisitorId: visitorId,
    }).sort({ createdAt: -1 });

    if (!conversation) {
      isNewConversation = true;
      conversation = await Conversation.create({
        user: widget.user,
        organization: widget.organization,
        agent: agent?._id || undefined,
        webWidget: widget._id,
        platform: 'web',
        customerVisitorId: visitorId,
        customerName: customerName || `Visitor ${visitorId.slice(-5).toUpperCase()}`,
        status: 'active',
        lastMessageAt: new Date(),
      });
    } else if (customerName && conversation.customerName.startsWith('Visitor ')) {
      conversation.customerName = customerName;
    }

    const userMsg = await conversation.addMessage({
      role: 'user',
      content: messageText,
      type: 'text',
      status: 'delivered',
      timestamp: new Date(),
    });

    // Respect human handoff state (do not interrupt a live human agent)
    if (conversation.status === 'human_handoff') {
      emitToUser(
        widget.user.toString(),
        'conversation_updated',
        {
          conversationId: conversation._id,
          platform: 'web',
          status: conversation.status,
          lastMessageAt: conversation.lastMessageAt,
          customerName: conversation.customerName,
          message: userMsg,
        },
        widget.organization.toString()
      );
      return res.status(200).json({
        status: 'success',
        data: {
          reply: null,
          handoff: true,
          conversationId: conversation._id,
        },
      });
    }

    // Check keyword-based human handoff
    if (agent && AIService.shouldHandoffToHuman(messageText, agent.humanHandoffKeywords)) {
      conversation.status = 'human_handoff';
      await conversation.save();
      const handoffMsg = agent.humanHandoffMessage || 'Connecting you to our support team. Please stay tuned!';
      await conversation.addMessage({
        role: 'assistant',
        content: handoffMsg,
        type: 'text',
        status: 'sent',
        timestamp: new Date(),
      });
      emitToUser(
        widget.user.toString(),
        'conversation_updated',
        {
          conversationId: conversation._id,
          platform: 'web',
          status: 'human_handoff',
          lastMessageAt: conversation.lastMessageAt,
          customerName: conversation.customerName,
        },
        widget.organization.toString()
      );
      return res.status(200).json({
        status: 'success',
        data: { reply: handoffMsg, handoff: true, conversationId: conversation._id },
      });
    }

    const contextMessages = await conversation.getRecentMessages();
    const effectiveAgent = agent || {
      user: widget.user,
      organization: widget.organization,
      name: widget.botName || widget.name,
      systemPrompt: 'You are a helpful e-commerce customer support and shopping assistant. Help visitors with products, pricing, orders, and returns concisely.',
      temperature: 0.6,
      maxTokens: 400,
      contextWindow: 10,
      aiProvider: 'openai',
      model: 'gpt-4o-mini',
    };

    const aiResult = await AIService.generate(
      effectiveAgent,
      contextMessages.slice(0, -1),
      messageText,
      'web',
      false,
      '',
      '',
      `web:${widget._id}:${visitorId}`
    );

    const replyText = AIService.sanitizeForPlatform(
      aiResult?.content || 'Thanks for reaching out! Our team will assist you shortly.',
      'web'
    );

    await conversation.addMessage({
      role: 'assistant',
      content: replyText,
      type: 'text',
      status: 'sent',
      tokens: aiResult?.tokensUsed || 0,
      timestamp: new Date(),
    });

    await WebWidget.updateOne(
      { _id: widget._id },
      {
        $inc: {
          ...(isNewConversation ? { 'stats.totalConversations': 1 } : {}),
          'stats.totalMessages': 2,
        },
        $set: { 'stats.lastActiveAt': new Date() },
      }
    ).catch(() => {});

    const updatedRecent = await conversation.getRecentMessages();
    emitToUser(
      widget.user.toString(),
      'conversation_updated',
      {
        conversationId: conversation._id,
        messages: updatedRecent,
        platform: 'web',
        status: conversation.status,
        lastMessageAt: conversation.lastMessageAt,
        customerName: conversation.customerName,
      },
      widget.organization.toString()
    );

    return res.status(200).json({
      status: 'success',
      data: {
        reply: replyText,
        handoff: false,
        conversationId: conversation._id,
      },
    });
  } catch (err) {
    logger.error(`[WebWidget] postPublicMessage error: ${err.message}`);
    return res.status(500).json({ status: 'error', message: 'Unable to send message right now.' });
  }
};
