/**
 * Central Meta (Facebook/Instagram/WhatsApp) Graph API version resolution.
 *
 * Meta shuts a Graph API version down roughly two years after release. The
 * code used to default to v19.0 (shut down 2026-05-21) and the sample env file
 * shipped with v18.0 (shut down 2026-01-26), so every outbound WhatsApp /
 * Instagram / Facebook send failed with "version deprecated" even though
 * webhooks kept arriving normally.
 *
 * We keep the env override, but automatically upgrade any version that is past
 * (or close to) its shutdown date so a stale .env cannot break messaging.
 */

const logger = require('./logger');

// Versions currently served by Meta (see Graph API changelog).
// Anything below MIN_SUPPORTED_MAJOR is auto-upgraded.
const MIN_SUPPORTED_MAJOR = 22;
const SAFE_DEFAULT_VERSION = 'v23.0';

let warnedAboutVersion = false;

const parseVersion = (value) => {
  if (!value || typeof value !== 'string') return null;
  const match = value.trim().match(/^v?(\d+)\.(\d+)$/i);
  if (!match) return null;
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    normalized: `v${parseInt(match[1], 10)}.${parseInt(match[2], 10)}`,
  };
};

const getMetaApiVersion = () => {
  const configured = (process.env.META_API_VERSION || '').trim();

  if (!configured) {
    return SAFE_DEFAULT_VERSION;
  }

  const parsed = parseVersion(configured);

  if (!parsed) {
    if (!warnedAboutVersion) {
      logger.warn(
        `[Meta API] Invalid META_API_VERSION "${configured}". Falling back to ${SAFE_DEFAULT_VERSION}.`
      );
      warnedAboutVersion = true;
    }
    return SAFE_DEFAULT_VERSION;
  }

  if (parsed.major < MIN_SUPPORTED_MAJOR) {
    if (!warnedAboutVersion) {
      logger.warn(
        `[Meta API] META_API_VERSION ${parsed.normalized} is retired/unsupported by Meta. ` +
          `Automatically using ${SAFE_DEFAULT_VERSION} instead. Please update your .env.`
      );
      warnedAboutVersion = true;
    }
    return SAFE_DEFAULT_VERSION;
  }

  return parsed.normalized;
};

const getMetaApiBase = () => `https://graph.facebook.com/${getMetaApiVersion()}`;

module.exports = {
  getMetaApiVersion,
  getMetaApiBase,
  SAFE_DEFAULT_VERSION,
};
