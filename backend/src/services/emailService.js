const { Resend } = require('resend');
const logger = require('../utils/logger');
const SystemSetting = require('../models/SystemSetting');

// Lazily initialized Resend client so dotenv load order or whitespace/quotes in env vars never break delivery
let cachedResendKey = '';
let cachedResendClient = null;

const cleanEnv = (val) => (typeof val === 'string' ? val.trim().replace(/^['"]|['"]$/g, '') : '');

const getResendClient = () => {
  const apiKey = cleanEnv(process.env.RESEND_API_KEY);
  if (!apiKey) return null;
  if (cachedResendClient && cachedResendKey === apiKey) {
    return cachedResendClient;
  }
  cachedResendKey = apiKey;
  cachedResendClient = new Resend(apiKey);
  return cachedResendClient;
};

const DEFAULT_EMAIL_FROM = 'Graxion Flow <support@graxion.in>';
const GRAXION_SENDER_DOMAIN = 'graxion.in';
const RESEND_SANDBOX_ADDRESS = 'onboarding@resend.dev';
const DEFAULT_BRAND_NAME = 'Graxion Flow';
const DEFAULT_LOGO_URL =
  'https://res.cloudinary.com/dh6uiegxw/image/upload/v1784957805/social_hub/qth6s6bzkoawy0q1qprl.png';

const getFrontendUrl = () =>
  (cleanEnv(process.env.FRONTEND_URL) || 'https://flow.graxion.in').replace(/\/+$/, '');

const getSupportEmail = () =>
  cleanEnv(process.env.EMAIL_REPLY_TO) || 'support@graxion.in';

/**
 * Emails must be sent from the Graxion domain (or Resend's official sandbox sender
 * `onboarding@resend.dev` when explicitly configured for testing before domain verification).
 * A stale EMAIL_FROM value from an old brand domain is replaced with DEFAULT_EMAIL_FROM.
 */
const getEmailFrom = () => {
  const configured = cleanEnv(process.env.EMAIL_FROM);
  if (!configured) return DEFAULT_EMAIL_FROM;

  const emailMatch = configured.match(/<?([^<>\s]+@[^<>\s]+)>?/);
  const address = (emailMatch?.[1] || '').toLowerCase();
  const domain = address.split('@')[1] || '';
  const isGraxion = domain === GRAXION_SENDER_DOMAIN || domain.endsWith(`.${GRAXION_SENDER_DOMAIN}`);
  const isResendSandbox = address === RESEND_SANDBOX_ADDRESS;

  if (isGraxion || isResendSandbox) return configured;

  logger.warn(
    `[EMAIL] EMAIL_FROM is using a non-Graxion domain (${domain || configured}). ` +
    `Sending as ${DEFAULT_EMAIL_FROM} instead. Verify ${GRAXION_SENDER_DOMAIN} in Resend.`
  );
  return DEFAULT_EMAIL_FROM;
};

const normalizeRecipients = (value) => {
  if (!value) return [];
  const rawList = Array.isArray(value) ? value : String(value).split(',');
  return rawList.map((item) => String(item || '').trim()).filter(Boolean);
};

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const htmlToPlainText = (html) =>
  String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const ACCENT_PALETTES = {
  brand: {
    bar: '#2563EB',
    badgeBg: '#EFF6FF',
    badgeBorder: '#BFDBFE',
    badgeText: '#1D4ED8',
    buttonBg: '#2563EB',
  },
  success: {
    bar: '#059669',
    badgeBg: '#ECFDF5',
    badgeBorder: '#A7F3D0',
    badgeText: '#047857',
    buttonBg: '#059669',
  },
  danger: {
    bar: '#DC2626',
    badgeBg: '#FEF2F2',
    badgeBorder: '#FECACA',
    badgeText: '#B91C1C',
    buttonBg: '#DC2626',
  },
  amber: {
    bar: '#D97706',
    badgeBg: '#FFFBEB',
    badgeBorder: '#FDE68A',
    badgeText: '#B45309',
    buttonBg: '#D97706',
  },
};

/**
 * Premium, email-client-compatible (Gmail, Apple Mail, Outlook) table layout
 * for all Graxion Flow transactional emails.
 */
const renderBrandedEmailLayout = ({
  preheader = '',
  category = 'NOTIFICATION',
  title = '',
  subtitle = '',
  bodyHtml = '',
  accent = 'brand',
  siteName = DEFAULT_BRAND_NAME,
  logoUrl = DEFAULT_LOGO_URL,
  supportEmail = getSupportEmail(),
  footerText = '',
}) => {
  const palette = ACCENT_PALETTES[accent] || ACCENT_PALETTES.brand;
  const frontendUrl = getFrontendUrl();
  const year = new Date().getFullYear();
  const safeSiteName = escapeHtml(siteName || DEFAULT_BRAND_NAME);
  const safeLogoUrl = logoUrl || DEFAULT_LOGO_URL;
  const safeSupport = escapeHtml(supportEmail || 'support@graxion.in');
  const resolvedFooter = escapeHtml(footerText || `© ${year} ${siteName || DEFAULT_BRAND_NAME}. All rights reserved.`);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(title || safeSiteName)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#0F172A;">
  ${preheader ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}&#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847;</div>` : ''}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F1F5F9;width:100%;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;width:100%;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.06);">
          <!-- Top Accent Bar -->
          <tr>
            <td style="height:4px;background-color:${palette.bar};font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Brand Header -->
          <tr>
            <td style="padding:24px 32px 20px 32px;border-bottom:1px solid #F1F5F9;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td valign="middle" style="padding-right:10px;">
                          <img src="${escapeHtml(safeLogoUrl)}" alt="${safeSiteName}" width="32" height="32" style="display:block;width:32px;height:32px;border-radius:8px;object-fit:contain;" />
                        </td>
                        <td valign="middle">
                          <span style="font-size:17px;font-weight:800;letter-spacing:-0.02em;color:#0F172A;">${safeSiteName}</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${palette.badgeBg};border:1px solid ${palette.badgeBorder};color:${palette.badgeText};font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(category)}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:32px 32px 28px 32px;">
              ${title ? `<h1 style="margin:0 0 8px 0;font-size:23px;line-height:1.3;font-weight:800;letter-spacing:-0.02em;color:#0F172A;">${escapeHtml(title)}</h1>` : ''}
              ${subtitle ? `<p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#64748B;">${escapeHtml(subtitle)}</p>` : ''}
              ${bodyHtml}
            </td>
          </tr>

          <!-- Support Strip -->
          <tr>
            <td style="padding:18px 32px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                Need assistance? Reply directly to this email or contact our team at
                <a href="mailto:${safeSupport}" style="color:#2563EB;font-weight:600;text-decoration:none;">${safeSupport}</a>.
              </p>
            </td>
          </tr>
        </table>

        <!-- Outer Footer -->
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;width:100%;">
          <tr>
            <td align="center" style="padding:20px 16px 8px 16px;">
              <p style="margin:0 0 8px 0;font-size:12px;color:#64748B;">
                <a href="${escapeHtml(frontendUrl)}/app/dashboard" style="color:#475569;text-decoration:none;font-weight:600;">Dashboard</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(frontendUrl)}/privacy-policy" style="color:#475569;text-decoration:none;font-weight:600;">Privacy Policy</a>
                &nbsp;&middot;&nbsp;
                <a href="${escapeHtml(frontendUrl)}/terms-of-service" style="color:#475569;text-decoration:none;font-weight:600;">Terms</a>
              </p>
              <p style="margin:0;font-size:11px;color:#94A3B8;line-height:1.5;">
                ${resolvedFooter}<br />
                AI-Powered Social Operations Workspace &middot; flow.graxion.in
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const renderPrimaryButton = ({ href, label, accent = 'brand' }) => {
  const palette = ACCENT_PALETTES[accent] || ACCENT_PALETTES.brand;
  const safeHref = escapeHtml(href);
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 18px 0;">
    <tr>
      <td align="center" style="border-radius:10px;background-color:${palette.buttonBg};">
        <a href="${safeHref}" target="_blank" style="display:inline-block;padding:13px 28px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;letter-spacing:0.01em;">${escapeHtml(label)} &rarr;</a>
      </td>
    </tr>
  </table>`;
};

const renderOtpCodeBox = ({ code, label = 'ONE-TIME VERIFICATION CODE', expiryText = 'Expires in 10 minutes', accent = 'brand' }) => {
  const palette = ACCENT_PALETTES[accent] || ACCENT_PALETTES.brand;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0;">
    <tr>
      <td align="center" style="background-color:#F8FAFC;border:1px solid #CBD5E1;border-radius:14px;padding:24px 20px;">
        <p style="margin:0 0 10px 0;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${palette.badgeText};">${escapeHtml(label)}</p>
        <p style="margin:0;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:36px;line-height:1.2;font-weight:800;letter-spacing:10px;color:#0F172A;padding-left:10px;">${escapeHtml(code)}</p>
        <p style="margin:12px 0 0 0;font-size:12px;color:#64748B;">${escapeHtml(expiryText)} &middot; Never share this code with anyone</p>
      </td>
    </tr>
  </table>`;
};

const renderInfoBox = ({ rows = [], accent = 'brand' }) => {
  const palette = ACCENT_PALETTES[accent] || ACCENT_PALETTES.brand;
  const rowsHtml = rows
    .map(
      ({ label, value }) => `<tr>
        <td style="padding:6px 0;font-size:13px;color:#64748B;width:130px;vertical-align:top;font-weight:600;">${escapeHtml(label)}</td>
        <td style="padding:6px 0;font-size:13px;color:#0F172A;vertical-align:top;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td>
      </tr>`
    )
    .join('');

  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0;background-color:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid ${palette.bar};border-radius:10px;">
    <tr>
      <td style="padding:14px 18px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rowsHtml}</table>
      </td>
    </tr>
  </table>`;
};

// Helper to compile a dynamic template with database overrides
const compileDynamicTemplate = async (templateKey, placeholders, fallbackSubject, fallbackHtml) => {
  try {
    const siteNameSetting = await SystemSetting.findOne({ key: 'branding_site_name' });
    const siteName = siteNameSetting ? siteNameSetting.value : DEFAULT_BRAND_NAME;

    const contactEmailSetting = await SystemSetting.findOne({ key: 'branding_contact_email' });
    const contactEmail = contactEmailSetting ? contactEmailSetting.value : getSupportEmail();

    const contactPhoneSetting = await SystemSetting.findOne({ key: 'branding_contact_phone' });
    const contactPhone = contactPhoneSetting ? contactPhoneSetting.value : '+1234567890';

    const footerTextSetting = await SystemSetting.findOne({ key: 'branding_footer_text' });
    const footerText = footerTextSetting
      ? footerTextSetting.value
      : `© ${new Date().getFullYear()} ${siteName}. All rights reserved.`;

    const logoSetting = await SystemSetting.findOne({ key: 'branding_logo_url' });
    const logoUrl = logoSetting ? logoSetting.value : DEFAULT_LOGO_URL;

    const allPlaceholders = {
      siteName,
      contactEmail,
      contactPhone,
      footerText,
      logoUrl,
      frontendUrl: getFrontendUrl(),
      ...placeholders,
    };

    const subjectSetting = await SystemSetting.findOne({ key: `email_template_${templateKey}_subject` });
    const bodySetting = await SystemSetting.findOne({ key: `email_template_${templateKey}_body` });

    let subject = subjectSetting ? subjectSetting.value : fallbackSubject;
    let body = bodySetting ? bodySetting.value : fallbackHtml;

    const replaceAll = (str, dict) => {
      if (!str) return '';
      return str.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, p1) => {
        return dict[p1] !== undefined ? dict[p1] : match;
      });
    };

    subject = replaceAll(subject, allPlaceholders);
    body = replaceAll(body, allPlaceholders);

    // Wrap plain-text DB template overrides inside the premium branded layout
    if (!body.includes('<!DOCTYPE html') && !body.includes('<html')) {
      const formattedBody = !body.includes('<div') && !body.includes('<table')
        ? `<div style="font-size:15px;line-height:1.7;color:#334155;white-space:pre-wrap;">${escapeHtml(body)}</div>`
        : body;

      body = renderBrandedEmailLayout({
        preheader: subject,
        category: 'GRAXION FLOW',
        title: subject,
        bodyHtml: formattedBody,
        siteName,
        logoUrl,
        supportEmail: contactEmail,
        footerText,
      });
    }

    return { subject, html: body };
  } catch (err) {
    logger.error('Error compiling dynamic email template:', err);
    return { subject: fallbackSubject, html: fallbackHtml };
  }
};

const sendEmail = async ({ to, subject, html, text, replyTo, cc, bcc, attachments, skipDynamicTemplate = false }) => {
  try {
    const recipients = normalizeRecipients(to);
    if (recipients.length === 0) {
      throw new Error('Recipient email address is required');
    }

    const safeHtml = html || '';
    let finalSubject = subject;
    let finalHtml = safeHtml;
    let templateKey = null;
    let placeholders = {};

    if (!skipDynamicTemplate && subject && safeHtml) {
      if (subject.toLowerCase().includes('welcome')) {
        templateKey = 'welcome';
        const match = safeHtml.match(/Welcome,\s*([^!<]+)/);
        placeholders.name = match ? match[1].trim() : 'User';
      } else if (subject.includes('Admin Authorization Code')) {
        templateKey = 'adminSignupOtp';
        const matchOtp = safeHtml.match(/>\s*([0-9A-Za-z]{6,8})\s*</) || safeHtml.match(/<b>([0-9A-Za-z]{6,8})<\/b>/);
        placeholders.otp = matchOtp ? matchOtp[1].trim() : '';
        const matchEmail = safeHtml.match(/request:\s*<strong>([^<]+)/);
        placeholders.targetEmail = matchEmail ? matchEmail[1].trim() : '';
      } else if (subject.includes('Admin Enrollment Approved')) {
        templateKey = 'adminSignupApproved';
        const matchName = safeHtml.match(/Hi\s*([^,]+)/);
        placeholders.name = matchName ? matchName[1].trim() : 'Admin';
        const matchKey = safeHtml.match(/Access Key:\s*([^\s<]+)/);
        placeholders.accessKey = matchKey ? matchKey[1].trim() : '';
      } else if (subject.toLowerCase().includes('verify')) {
        templateKey = 'verifyEmail';
        const matchName = safeHtml.match(/Hi\s*([^,]+)/);
        placeholders.name = matchName ? matchName[1].trim() : 'User';
        const matchToken = safeHtml.match(/token=([^"&]+)/);
        placeholders.token = matchToken ? matchToken[1] : '';
        placeholders.verifyLink = placeholders.token ? `${getFrontendUrl()}/verify-email?token=${placeholders.token}` : '';
      } else if (subject.toLowerCase().includes('reset')) {
        templateKey = 'resetPassword';
        const matchName = safeHtml.match(/Hi\s*([^,]+)/);
        placeholders.name = matchName ? matchName[1].trim() : 'User';
        const matchToken = safeHtml.match(/token=([^"&]+)/);
        placeholders.token = matchToken ? matchToken[1] : '';
        placeholders.resetLink = placeholders.token ? `${getFrontendUrl()}/reset-password?token=${placeholders.token}` : '';
      } else if (subject.toLowerCase().includes('subscription') || subject.toLowerCase().includes('activated')) {
        templateKey = 'subscriptionConfirmed';
        const matchName = safeHtml.match(/Hi\s*([^,]+)/);
        placeholders.name = matchName ? matchName[1].trim() : 'User';
        const matchPlan = safeHtml.match(/your\s*([^\s]+)\s*plan/);
        placeholders.plan = matchPlan ? matchPlan[1] : 'Premium';
      } else if (subject.toLowerCase().includes('security') || subject.toLowerCase().includes('otp') || subject.toLowerCase().includes('verification')) {
        templateKey = 'otpChallenge';
        const matchOtp = safeHtml.match(/>\s*([0-9A-Za-z]{6,8})\s*</) || safeHtml.match(/otp challenge/i);
        placeholders.otp = matchOtp ? matchOtp[1].trim() : '';
        const matchIp = safeHtml.match(/IP address:\s*<strong>([^<]+)/);
        placeholders.ip = matchIp ? matchIp[1].trim() : 'Unknown IP';
      } else if (subject.toLowerCase().includes('role')) {
        templateKey = 'roleAssignmentOtp';
        const matchOtp = safeHtml.match(/>\s*([0-9A-Za-z]{6,8})\s*</);
        placeholders.otp = matchOtp ? matchOtp[1].trim() : '';
        const matchUser = safeHtml.match(/change the role of\s*<strong>([^<]+)/);
        placeholders.targetUserName = matchUser ? matchUser[1].trim() : 'User';
        const matchRole = safeHtml.match(/to\s*<strong>([^<]+)/);
        placeholders.newRole = matchRole ? matchRole[1].trim() : 'Admin';
      } else if (subject.toLowerCase().includes('ai agent generation failed') || subject.includes('AI Agent Generation Failed')) {
        templateKey = 'aiGenerationFailed';
        const matchAgent = safeHtml.match(/agent <b>([^<]+)/i);
        placeholders.agentName = matchAgent ? matchAgent[1].trim() : 'Agent';
        const matchPlatform = safeHtml.match(/on (whatsapp|instagram|facebook|telegram)/i);
        placeholders.platform = matchPlatform ? matchPlatform[1].trim() : 'messaging platform';
        const matchError = safeHtml.match(/Error:<\/b>\s*([^<]+)/i);
        placeholders.errorMsg = matchError ? matchError[1].trim() : 'Unknown Error';
        const matchUserMsg = safeHtml.match(/Message:<\/b>\s*([^<]+)/i);
        placeholders.userMsg = matchUserMsg ? matchUserMsg[1].trim() : 'N/A';
      }
    }

    if (templateKey) {
      const compiled = await compileDynamicTemplate(templateKey, placeholders, subject, safeHtml);
      finalSubject = compiled.subject;
      finalHtml = compiled.html;
    }

    // Automatically wrap ad-hoc partial HTML snippets (from billing/cron/admin routes)
    // in the branded Graxion Flow layout so every outgoing email looks cohesive and premium
    if (finalHtml && !/<!DOCTYPE\s+html/i.test(finalHtml) && !/<html[\s>]/i.test(finalHtml)) {
      const lowerSubj = String(finalSubject || '').toLowerCase();
      const autoAccent =
        lowerSubj.includes('cancel') || lowerSubj.includes('denied') || lowerSubj.includes('fail') || lowerSubj.includes('expired')
          ? 'danger'
          : lowerSubj.includes('activated') || lowerSubj.includes('approved') || lowerSubj.includes('welcome') || lowerSubj.includes('refund')
          ? 'success'
          : lowerSubj.includes('warning') || lowerSubj.includes('alert') || lowerSubj.includes('expir')
          ? 'amber'
          : 'brand';

      finalHtml = renderBrandedEmailLayout({
        preheader: finalSubject,
        category: autoAccent === 'success' ? 'ACCOUNT UPDATE' : autoAccent === 'danger' ? 'IMPORTANT NOTICE' : 'NOTIFICATION',
        title: finalSubject || DEFAULT_BRAND_NAME,
        bodyHtml: `<div style="font-size:15px;line-height:1.65;color:#334155;">${finalHtml}</div>`,
        accent: autoAccent,
      });
    }

    const resendClient = getResendClient();
    if (!resendClient) {
      logger.warn('RESEND_API_KEY is missing. Email not sent, logging for debug:', { service: 'email', provider: 'resend' });
      logger.info(`To: ${recipients.join(', ')}, Subject: ${finalSubject}`);
      return { skipped: true, reason: 'RESEND_API_KEY_MISSING' };
    }

    const plainText = text || (finalHtml ? htmlToPlainText(finalHtml) : undefined);

    const resendPayload = {
      from: getEmailFrom(),
      replyTo: cleanEnv(replyTo) || getSupportEmail(),
      to: recipients,
      subject: finalSubject,
      ...(finalHtml ? { html: finalHtml } : {}),
      ...(plainText ? { text: plainText } : {}),
      ...(cc ? { cc: normalizeRecipients(cc) } : {}),
      ...(bcc ? { bcc: normalizeRecipients(bcc) } : {}),
      ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
    };

    const { data, error } = await resendClient.emails.send(resendPayload);

    if (error) {
      logger.error('Resend API Error:', { service: 'email', provider: 'resend', error });
      throw new Error(error.message || 'Resend rejected the email request');
    }

    logger.info(`Email sent successfully via Resend. ID: ${data?.id}`, { service: 'email', provider: 'resend' });
    return { id: data?.id, data };
  } catch (err) {
    logger.error('Email send failed:', { service: 'email', provider: 'resend', error: err.message });
    throw new Error(`Email delivery failed: ${err.message}`);
  }
};

const emailTemplates = {
  signupEmailOtp: (name, otpCode) => ({
    subject: `${otpCode} is your Graxion Flow verification code`,
    skipDynamicTemplate: true,
    html: renderBrandedEmailLayout({
      preheader: `Use verification code ${otpCode} to confirm your email and finish creating your Graxion Flow account.`,
      category: 'EMAIL VERIFICATION',
      title: 'Confirm your email address',
      subtitle: 'One quick step before your Graxion Flow workspace is ready.',
      accent: 'brand',
      bodyHtml: `
        <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
          Hi <strong style="color:#0F172A;">${escapeHtml(name || 'there')}</strong>,
        </p>
        <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
          Thanks for signing up for <strong style="color:#0F172A;">Graxion Flow</strong>. Enter the 6-digit verification code below on the signup page to verify your email address:
        </p>
        ${renderOtpCodeBox({
          code: otpCode,
          label: 'YOUR VERIFICATION CODE',
          expiryText: 'Valid for 10 minutes',
          accent: 'brand',
        })}
        <p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
          Didn&apos;t request this code? You can safely ignore this email — no account will be created without entering this code.
        </p>
      `,
    }),
  }),

  welcome: (name) => {
    const dashboardUrl = `${getFrontendUrl()}/app/dashboard`;
    return {
      subject: 'Welcome to Graxion Flow!',
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: `Welcome aboard, ${name || 'there'}! Connect your social channels and launch 24/7 AI automation in minutes.`,
        category: 'WELCOME',
        title: `Welcome to Graxion Flow, ${name || 'there'}!`,
        subtitle: 'Your AI-powered social operations workspace is live and ready.',
        accent: 'success',
        bodyHtml: `
          <p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:#334155;">
            Your email has been verified and your workspace is ready. Here&apos;s how to go live in under 10 minutes:
          </p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 8px 0;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">
            <tr>
              <td style="padding:18px 20px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td width="28" valign="top" style="padding:4px 0;font-size:13px;font-weight:800;color:#2563EB;">01</td>
                    <td style="padding:4px 0 10px 0;font-size:14px;line-height:1.5;color:#334155;">
                      <strong style="color:#0F172A;">Connect your channels</strong> — Link WhatsApp Business, Instagram, Facebook, Telegram, YouTube, or LinkedIn.
                    </td>
                  </tr>
                  <tr>
                    <td width="28" valign="top" style="padding:4px 0;font-size:13px;font-weight:800;color:#2563EB;">02</td>
                    <td style="padding:4px 0 10px 0;font-size:14px;line-height:1.5;color:#334155;">
                      <strong style="color:#0F172A;">Train your AI agent</strong> — Upload your catalog, FAQs, and policies for instant 24/7 replies.
                    </td>
                  </tr>
                  <tr>
                    <td width="28" valign="top" style="padding:4px 0;font-size:13px;font-weight:800;color:#2563EB;">03</td>
                    <td style="padding:4px 0;font-size:14px;line-height:1.5;color:#334155;">
                      <strong style="color:#0F172A;">Automate DMs &amp; comments</strong> — Turn Reel comments and incoming messages into qualified leads automatically.
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
          ${renderPrimaryButton({ href: dashboardUrl, label: 'Open Your Workspace', accent: 'brand' })}
          <p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
            We&apos;re excited to help you scale faster with zero tab-switching.
          </p>
        `,
      }),
    };
  },

  teamInviteNew: (email) => {
    const inviteUrl = `${getFrontendUrl()}/register?email=${encodeURIComponent(email)}`;
    return {
      subject: 'You have been invited to join a Graxion Flow workspace',
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: 'Accept your team invitation to collaborate on Graxion Flow.',
        category: 'WORKSPACE INVITE',
        title: 'You’re invited to collaborate',
        subtitle: 'A team member has invited you to join their workspace on Graxion Flow.',
        accent: 'brand',
        bodyHtml: `
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
            You have been invited to join a workspace using <strong style="color:#0F172A;">${escapeHtml(email)}</strong>.
          </p>
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            Create your account in seconds to access the unified inbox, AI agents, and social automation tools with your team.
          </p>
          ${renderPrimaryButton({ href: inviteUrl, label: 'Accept Invite & Sign Up', accent: 'brand' })}
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;word-break:break-all;">
            Or copy this link into your browser: <a href="${escapeHtml(inviteUrl)}" style="color:#2563EB;text-decoration:none;">${escapeHtml(inviteUrl)}</a>
          </p>
        `,
      }),
    };
  },

  teamInviteExisting: (email) => {
    const dashboardUrl = `${getFrontendUrl()}/app/dashboard`;
    return {
      subject: 'You have been added to a Graxion Flow workspace',
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: 'You now have access to a new workspace in your Graxion Flow account.',
        category: 'WORKSPACE ACCESS',
        title: 'New workspace access granted',
        subtitle: 'You have been added as a team member.',
        accent: 'success',
        bodyHtml: `
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
            Great news! Your account (<strong style="color:#0F172A;">${escapeHtml(email)}</strong>) has been added to a new workspace on Graxion Flow.
          </p>
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            Sign in to your dashboard and use the workspace switcher in the top navigation bar to jump right in.
          </p>
          ${renderPrimaryButton({ href: dashboardUrl, label: 'Go to Dashboard', accent: 'brand' })}
        `,
      }),
    };
  },

  verifyEmail: (name, token) => {
    const verifyUrl = `${getFrontendUrl()}/verify-email?token=${encodeURIComponent(token)}`;
    return {
      subject: 'Verify your Graxion Flow email',
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: 'Confirm your email address to secure your Graxion Flow account.',
        category: 'EMAIL VERIFICATION',
        title: 'Verify your email address',
        subtitle: 'Please confirm your email to keep your account secure.',
        accent: 'brand',
        bodyHtml: `
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
            Hi <strong style="color:#0F172A;">${escapeHtml(name || 'there')}</strong>,
          </p>
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            Click the button below to verify your email address. For security, this verification link will expire in <strong>24 hours</strong>.
          </p>
          ${renderPrimaryButton({ href: verifyUrl, label: 'Verify Email Address', accent: 'brand' })}
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;word-break:break-all;">
            If the button doesn&apos;t work, paste this link into your browser:<br />
            <a href="${escapeHtml(verifyUrl)}" style="color:#2563EB;text-decoration:none;">${escapeHtml(verifyUrl)}</a>
          </p>
        `,
      }),
    };
  },

  resetPassword: (name, token) => {
    const resetUrl = `${getFrontendUrl()}/reset-password?token=${encodeURIComponent(token)}`;
    return {
      subject: 'Reset your Graxion Flow password',
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: 'A password reset was requested for your Graxion Flow account.',
        category: 'SECURITY',
        title: 'Reset your password',
        subtitle: 'Use the secure link below to choose a new password.',
        accent: 'danger',
        bodyHtml: `
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
            Hi <strong style="color:#0F172A;">${escapeHtml(name || 'there')}</strong>,
          </p>
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            We received a request to reset the password for your Graxion Flow account. Click the button below to create a new password. This link expires in <strong>1 hour</strong>.
          </p>
          ${renderPrimaryButton({ href: resetUrl, label: 'Reset Password', accent: 'danger' })}
          <p style="margin:0 0 12px 0;font-size:13px;line-height:1.6;color:#64748B;">
            If you didn&apos;t request a password reset, you can safely ignore this email — your password will remain unchanged.
          </p>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#94A3B8;word-break:break-all;">
            Direct link: <a href="${escapeHtml(resetUrl)}" style="color:#2563EB;text-decoration:none;">${escapeHtml(resetUrl)}</a>
          </p>
        `,
      }),
    };
  },

  subscriptionConfirmed: (name, plan) => {
    const billingUrl = `${getFrontendUrl()}/app/billing`;
    return {
      subject: `Subscription Activated — ${plan} Plan`,
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: `Your ${plan} plan on Graxion Flow is now active.`,
        category: 'BILLING CONFIRMED',
        title: 'Your subscription is active!',
        subtitle: `Thank you for upgrading to the ${plan} plan.`,
        accent: 'success',
        bodyHtml: `
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
            Hi <strong style="color:#0F172A;">${escapeHtml(name || 'there')}</strong>,
          </p>
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            Your payment has been confirmed and all features included in your upgraded plan are unlocked immediately.
          </p>
          ${renderInfoBox({
            accent: 'success',
            rows: [
              { label: 'Active Plan', value: String(plan || 'Premium').toUpperCase() },
              { label: 'Status', value: 'Active & Ready' },
            ],
          })}
          ${renderPrimaryButton({ href: billingUrl, label: 'View Billing & Invoices', accent: 'success' })}
        `,
      }),
    };
  },

  otpChallenge: (otpCode, ip) => ({
    subject: 'Security Alert: Login Verification Required',
    skipDynamicTemplate: true,
    html: renderBrandedEmailLayout({
      preheader: `Your Graxion Flow login security code is ${otpCode}.`,
      category: 'SECURITY ALERT',
      title: 'Verify your sign-in attempt',
      subtitle: 'We noticed a sign-in from an unrecognized location or device.',
      accent: 'amber',
      bodyHtml: `
        <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
          To protect your workspace, please enter the one-time verification code below to continue signing in:
        </p>
        ${renderOtpCodeBox({
          code: otpCode,
          label: 'LOGIN SECURITY CODE',
          expiryText: 'Valid for 5 minutes',
          accent: 'amber',
        })}
        ${renderInfoBox({
          accent: 'amber',
          rows: [
            { label: 'IP Address', value: ip || 'Unknown IP' },
            { label: 'Action', value: 'Sign-In Security Challenge' },
          ],
        })}
        <p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
          If this wasn&apos;t you, do not share this code and reset your password immediately.
        </p>
      `,
    }),
  }),

  roleAssignmentOtp: (otpCode, targetUserName, newRole) => ({
    subject: 'Action Required: Confirm User Role Assignment',
    skipDynamicTemplate: true,
    html: renderBrandedEmailLayout({
      preheader: `Confirm role change for ${targetUserName} using verification code ${otpCode}.`,
      category: 'ADMIN SECURITY',
      title: 'Confirm role assignment',
      subtitle: 'Administrative verification is required for this permission change.',
      accent: 'brand',
      bodyHtml: `
        <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
          Please review the role update details below and enter the verification code to confirm:
        </p>
        ${renderInfoBox({
          accent: 'brand',
          rows: [
            { label: 'Target User', value: targetUserName || 'User' },
            { label: 'New Role', value: String(newRole || 'ADMIN').toUpperCase() },
          ],
        })}
        ${renderOtpCodeBox({
          code: otpCode,
          label: 'ADMIN CONFIRMATION CODE',
          expiryText: 'Valid for 10 minutes',
          accent: 'brand',
        })}
        <p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
          If you did not initiate this request, you can safely ignore this email.
        </p>
      `,
    }),
  }),

  adminSignupOtp: (otpCode, targetEmail) => ({
    subject: 'Admin Authorization Code — Graxion Flow',
    skipDynamicTemplate: true,
    html: renderBrandedEmailLayout({
      preheader: `Authorization code ${otpCode} for admin signup approval.`,
      category: 'ADMIN APPROVAL',
      title: 'Admin approval verification',
      subtitle: 'Authorize a new administrator enrollment request.',
      accent: 'danger',
      bodyHtml: `
        <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
          You are approving a new administrator signup request. Enter the dynamic code below to confirm this privileged action:
        </p>
        ${renderInfoBox({
          accent: 'danger',
          rows: [{ label: 'Applicant Email', value: targetEmail || 'N/A' }],
        })}
        ${renderOtpCodeBox({
          code: otpCode,
          label: 'AUTHORIZATION CODE',
          expiryText: 'Valid for 5 minutes',
          accent: 'danger',
        })}
        <p style="margin:0;font-size:13px;line-height:1.6;color:#64748B;">
          If you did not initiate this approval, alert system security immediately.
        </p>
      `,
    }),
  }),

  adminSignupApproved: (name, accessKey) => {
    const adminUrl = `${getFrontendUrl()}/admin/login`;
    return {
      subject: 'Admin Enrollment Approved — Graxion Flow',
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: 'Your administrator access to Graxion Flow has been approved.',
        category: 'ADMIN ACCESS',
        title: 'Admin enrollment approved',
        subtitle: 'Your privileged access credentials are ready.',
        accent: 'success',
        bodyHtml: `
          <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">
            Hi <strong style="color:#0F172A;">${escapeHtml(name || 'Admin')}</strong>,
          </p>
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            Your request to join Graxion Flow as a <strong style="color:#0F172A;">System Administrator</strong> has been approved. Store your access key securely:
          </p>
          ${renderOtpCodeBox({
            code: accessKey,
            label: 'ADMIN ACCESS KEY',
            expiryText: 'Keep this credential strictly confidential',
            accent: 'success',
          })}
          ${renderPrimaryButton({ href: adminUrl, label: 'Open Admin Portal', accent: 'success' })}
        `,
      }),
    };
  },

  aiGenerationFailed: (agentName, platform, errorMsg, userMsg) => {
    const agentsUrl = `${getFrontendUrl()}/app/agents`;
    return {
      subject: `AI Agent Alert: Reply paused on ${platform}`,
      skipDynamicTemplate: true,
      html: renderBrandedEmailLayout({
        preheader: `Your AI agent ${agentName} encountered an error while replying on ${platform}.`,
        category: 'SYSTEM ALERT',
        title: 'AI reply could not be generated',
        subtitle: 'We safely paused this reply so no broken message was sent to your customer.',
        accent: 'danger',
        bodyHtml: `
          <p style="margin:0 0 6px 0;font-size:15px;line-height:1.65;color:#334155;">
            Your AI agent encountered an error while generating a response. Please review your AI provider keys or agent configuration:
          </p>
          ${renderInfoBox({
            accent: 'danger',
            rows: [
              { label: 'AI Agent', value: agentName || 'Agent' },
              { label: 'Channel', value: String(platform || 'Messaging').toUpperCase() },
              { label: 'Error', value: errorMsg || 'Unknown error' },
              { label: 'Customer Message', value: userMsg || 'N/A' },
            ],
          })}
          ${renderPrimaryButton({ href: agentsUrl, label: 'Inspect AI Agent Settings', accent: 'brand' })}
        `,
      }),
    };
  },
};

module.exports = { sendEmail, emailTemplates, renderBrandedEmailLayout };
