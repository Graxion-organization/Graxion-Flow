const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const rawEncryptionKey =
  process.env.ENCRYPTION_KEY ||
  (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined
    ? 'test_only_32_byte_encryption_key'
    : null);
if (!rawEncryptionKey) {
  throw new Error('FATAL: ENCRYPTION_KEY environment variable is missing.');
}
const KEY = Buffer.from(rawEncryptionKey, 'utf8').slice(0, 32);

const isEncrypted = (value) => {
  if (!value || typeof value !== 'string') return false;
  const parts = value.split(':');
  return (
    parts.length === 3 &&
    parts[0].length === 32 &&
    parts[1].length === 32 &&
    parts[2].length > 0 &&
    parts.every((p) => /^[0-9a-f]+$/i.test(p))
  );
};

const encrypt = (text) => {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
};

const encryptIfNeeded = (value) => {
  if (!value || typeof value !== 'string') return value;
  if (isEncrypted(value)) return value;
  return encrypt(value);
};

const decrypt = (encryptedText) => {
  const [ivHex, authTagHex, encrypted] = encryptedText.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
};

/**
 * Decrypt a stored secret while tolerating legacy plaintext values.
 *
 * Accounts connected before token encryption was enforced used to store the
 * raw bearer token. Calling decrypt() on those values throws and, in the
 * WhatsApp pipeline, meant the customer message was never persisted and the
 * reply could never be sent. A value that does not look like our
 * `iv:authTag:ciphertext` format is treated as plaintext.
 */
const safeDecrypt = (value) => {
  if (!value || typeof value !== 'string') return value;
  if (!isEncrypted(value)) return value;
  try {
    return decrypt(value);
  } catch (err) {
    // Token exists in encrypted form but the key does not match (rotated key).
    // Re-throw so callers can surface an actionable "reconnect your account".
    err.code = 'TOKEN_DECRYPT_FAILED';
    throw err;
  }
};

module.exports = { encrypt, decrypt, safeDecrypt, isEncrypted, encryptIfNeeded };
