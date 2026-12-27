const mongoose = require('mongoose');
const crypto = require('crypto');

const generatePublicKey = () => `gw_${crypto.randomBytes(16).toString('hex')}`;

const normalizeDomainEntry = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  let val = raw.trim().toLowerCase();
  if (!val) return '';
  // Strip protocol & path if user pasted a full URL
  val = val.replace(/^https?:\/\//, '');
  val = val.split('/')[0].split('?')[0].split('#')[0];
  // Strip optional port except when checking hostname
  val = val.replace(/:\d+$/, '').trim();
  // Allow only valid hostnames or leading wildcard *.domain.tld (block overly broad *.com)
  if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(val)) return '';
  if (val.startsWith('*.') && !val.slice(2).includes('.')) return '';
  return val;
};

const webWidgetSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    agent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Agent',
      default: null,
    },
    publicKey: {
      type: String,
      unique: true,
      required: true,
      default: generatePublicKey,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Widget name is required'],
      trim: true,
      maxlength: [60, 'Widget name cannot exceed 60 characters'],
    },
    botName: {
      type: String,
      trim: true,
      default: 'Store Assistant',
      maxlength: [40, 'Bot name cannot exceed 40 characters'],
    },
    welcomeMessage: {
      type: String,
      trim: true,
      default: 'Hi! Looking for a product or help with an order? Ask me anything.',
      maxlength: [400, 'Welcome message cannot exceed 400 characters'],
    },
    placeholder: {
      type: String,
      trim: true,
      default: 'Type your message...',
      maxlength: [80, 'Placeholder cannot exceed 80 characters'],
    },
    iconUrl: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Icon URL is too long'],
    },
    iconPublicId: {
      type: String,
      trim: true,
      default: '',
    },
    brandColor: {
      type: String,
      trim: true,
      default: '#FF6A00',
      match: [/^#[0-9a-fA-F]{6}$/, 'Brand color must be a valid 6-digit hex color'],
    },
    position: {
      type: String,
      enum: ['bottom-right', 'bottom-left', 'top-right', 'top-left'],
      default: 'bottom-right',
    },
    buttonSize: {
      type: String,
      enum: ['sm', 'md', 'lg', 'custom'],
      default: 'md',
    },
    customButtonSize: {
      type: Number,
      min: 36,
      max: 96,
      default: 56,
    },
    panelWidth: {
      type: Number,
      min: 280,
      max: 520,
      default: 360,
    },
    panelHeight: {
      type: Number,
      min: 340,
      max: 760,
      default: 520,
    },
    offsetX: {
      type: Number,
      min: 0,
      max: 200,
      default: 20,
    },
    offsetY: {
      type: Number,
      min: 0,
      max: 200,
      default: 20,
    },
    showPoweredBy: {
      type: Boolean,
      default: true,
    },
    quickPrompts: {
      type: [String],
      default: ['Track my order', 'Show best sellers', 'Shipping & returns'],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= 5,
        message: 'Maximum 5 quick prompts allowed',
      },
    },
    allowedDomains: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    stats: {
      totalConversations: { type: Number, default: 0 },
      totalMessages: { type: Number, default: 0 },
      lastActiveAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
  }
);

webWidgetSchema.index({ organization: 1, createdAt: -1 });

webWidgetSchema.statics.generatePublicKey = generatePublicKey;
webWidgetSchema.statics.normalizeDomainEntry = normalizeDomainEntry;

/**
 * Checks whether an incoming Origin or Referer header matches the widget's allowedDomains.
 * When allowedDomains is empty, allows requests only in non-strict mode (warns in dashboard).
 */
webWidgetSchema.methods.isOriginAllowed = function (originOrReferer) {
  const list = Array.isArray(this.allowedDomains)
    ? this.allowedDomains.map(normalizeDomainEntry).filter(Boolean)
    : [];

  if (list.length === 0) {
    return true;
  }

  if (!originOrReferer || typeof originOrReferer !== 'string') {
    return false;
  }

  let hostname = '';
  try {
    hostname = new URL(originOrReferer).hostname.toLowerCase();
  } catch {
    return false;
  }

  if (!hostname) return false;

  return list.some((pattern) => {
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2);
      return hostname === base || hostname.endsWith(`.${base}`);
    }
    return hostname === pattern;
  });
};

module.exports = mongoose.model('WebWidget', webWidgetSchema);
