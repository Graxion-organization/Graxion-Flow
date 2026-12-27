const crypto = require('crypto');
const AppError = require('../utils/AppError');

// Dedicated CSRF secret key — never reuses JWT_SECRET
const EPHEMERAL_CSRF_SECRET = crypto.randomBytes(32).toString('hex');
const getSecret = () => process.env.CSRF_SECRET || process.env.ENCRYPTION_KEY || EPHEMERAL_CSRF_SECRET;

/**
 * Generate CSRF token and set secure cookie
 */
const generateCsrfToken = (req, res) => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const secret = getSecret();
  const signature = crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
  const token = `${rawToken}.${signature}`;

  const isProduction = process.env.NODE_ENV === 'production';
  const isHttps = req?.secure || req?.headers?.['x-forwarded-proto'] === 'https' || isProduction;

  // Set the hash in an httpOnly cookie for browsers supporting cross-site cookies
  res.cookie('_csrfSecret', signature, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  });

  // Return the signed token to the client
  return token;
};

/**
 * Validate CSRF token on mutating requests
 */
const validateCsrf = (req, res, next) => {
  // Skip for GET, HEAD, OPTIONS
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  // Skip webhooks, data-deletion callbacks, auth refresh-token endpoint, and private S2S Developer API v1
  if (
    req.originalUrl.includes('/webhook') || 
    req.originalUrl.includes('/api/whatsapp/webhook') ||
    req.originalUrl.includes('/data-deletion') ||
    req.originalUrl.includes('/api/auth/refresh-token') ||
    req.originalUrl.startsWith('/api/developer/v1') ||
    req.originalUrl.startsWith('/api/widget/')
  ) {
    return next();
  }

  // Skip CSRF for server-to-server Graxion Proxy Admin requests authenticated by shared secret
  const proxySecret = req.headers['x-graxion-proxy-secret'];
  const expectedProxySecret = process.env.GRAXION_PROXY_SECRET;
  if (
    proxySecret &&
    expectedProxySecret &&
    typeof proxySecret === 'string' &&
    typeof expectedProxySecret === 'string'
  ) {
    const cleanProvided = proxySecret.trim();
    const cleanExpected = expectedProxySecret.trim();
    if (cleanProvided && cleanExpected) {
      const providedBuf = Buffer.from(cleanProvided);
      const expectedBuf = Buffer.from(cleanExpected);
      if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return next();
      }
    }
  }

  // Skip CSRF for Bearer-authenticated admin API requests (browsers never auto-attach Authorization headers on CSRF)
  const hasBearerAuth =
    typeof req.headers.authorization === 'string' &&
    req.headers.authorization.startsWith('Bearer ') &&
    req.headers.authorization.trim().length > 7;
  const isAdminPath =
    req.originalUrl.startsWith('/api/admin') ||
    req.originalUrl.startsWith('/admin');
  if (hasBearerAuth && isAdminPath) {
    return next();
  }

  const token = req.headers['x-csrf-token'];
  if (!token) {
    return next(new AppError('CSRF token missing. Request blocked.', 403));
  }

  const secret = getSecret();

  // If token is signed (contains rawToken.signature)
  if (token.includes('.')) {
    const parts = token.split('.');
    if (parts.length !== 2) {
      return next(new AppError('Invalid CSRF token format. Request blocked.', 403));
    }
    const [rawToken, signature] = parts;
    const expectedSignature = crypto.createHmac('sha256', secret).update(rawToken).digest('hex');

    const expectedBuffer = Buffer.from(expectedSignature);
    const signatureBuffer = Buffer.from(signature);

    if (expectedBuffer.length !== signatureBuffer.length || !crypto.timingSafeEqual(expectedBuffer, signatureBuffer)) {
      return next(new AppError('Invalid CSRF token signature. Request blocked.', 403));
    }

    // If cookie is also present, verify cookie signature match
    const hash = req.cookies?.['_csrfSecret'];
    if (hash) {
      const hashBuffer = Buffer.from(hash);
      if (signatureBuffer.length === hashBuffer.length && !crypto.timingSafeEqual(signatureBuffer, hashBuffer)) {
        return next(new AppError('CSRF cookie mismatch. Request blocked.', 403));
      }
    }
  } else {
    // Legacy token validation
    const hash = req.cookies?.['_csrfSecret'];
    if (!hash) {
      return next(new AppError('CSRF token missing. Request blocked.', 403));
    }
    const expectedHash = crypto.createHmac('sha256', secret).update(token).digest('hex');
    const expectedBuffer = Buffer.from(expectedHash);
    const hashBuffer = Buffer.from(hash);

    if (expectedBuffer.length !== hashBuffer.length || !crypto.timingSafeEqual(expectedBuffer, hashBuffer)) {
      return next(new AppError('Invalid CSRF token. Request blocked.', 403));
    }
  }

  next();
};

module.exports = { generateCsrfToken, validateCsrf };
