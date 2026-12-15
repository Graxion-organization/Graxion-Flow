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

const getFrontendUrl = () =>
  (cleanEnv(process.env.FRONTEND_URL) || 'https://flow.graxion.in').replace(/\/+$/, '');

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

// Helper to compile a dynamic template with database overrides
const compileDynamicTemplate = async (templateKey, placeholders, fallbackSubject, fallbackHtml) => {
  try {
    // 1. Fetch site name dynamically for branding
    const siteNameSetting = await SystemSetting.findOne({ key: 'branding_site_name' });
    const siteName = siteNameSetting ? siteNameSetting.value : 'Graxion Flow';
    
    const contactEmailSetting = await SystemSetting.findOne({ key: 'branding_contact_email' });
    const contactEmail = contactEmailSetting ? contactEmailSetting.value : 'support@graxion.in';

    const contactPhoneSetting = await SystemSetting.findOne({ key: 'branding_contact_phone' });
    const contactPhone = contactPhoneSetting ? contactPhoneSetting.value : '+1234567890';

    const footerTextSetting = await SystemSetting.findOne({ key: 'branding_footer_text' });
    const footerText = footerTextSetting ? footerTextSetting.value : `© ${new Date().getFullYear()} Graxion Flow. All rights reserved.`;

    const logoSetting = await SystemSetting.findOne({ key: 'branding_logo_url' });
    const logoUrl = logoSetting ? logoSetting.value : '';

    // Merge default placeholders
    const allPlaceholders = {
      siteName,
      contactEmail,
      contactPhone,
      footerText,
      logoUrl,
      frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
      ...placeholders
    };

    // 2. Fetch templates from DB
    const subjectSetting = await SystemSetting.findOne({ key: `email_template_${templateKey}_subject` });
    const bodySetting = await SystemSetting.findOne({ key: `email_template_${templateKey}_body` });

    let subject = subjectSetting ? subjectSetting.value : fallbackSubject;
    let body = bodySetting ? bodySetting.value : fallbackHtml;

    // 3. Compile placeholders using regex: replacing {{key}}
    const replaceAll = (str, dict) => {
      if (!str) return '';
      return str.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, p1) => {
        return dict[p1] !== undefined ? dict[p1] : match;
      });
    };

    subject = replaceAll(subject, allPlaceholders);
    body = replaceAll(body, allPlaceholders);

    // If it's a raw body, wrap it in a gorgeous default HTML layout container with dynamic logo and footer!
    if (!body.includes('<div') && !body.includes('<html')) {
      body = `<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e4e4e7;border-radius:12px;padding:24px;color:#18181b;">
        ${logoUrl ? `<div style="text-align:center;margin-bottom:20px;"><img src="${logoUrl}" alt="${siteName}" style="max-height:50px;"/></div>` : ''}
        <h2 style="color:#25D366;margin-top:0;">${subject}</h2>
        <div style="font-size:16px;line-height:1.6;color:#3f3f46;white-space:pre-wrap;">${body}</div>
        <hr style="border:0;border-top:1px solid #e4e4e7;margin:24px 0;"/>
        <p style="font-size:12px;color:#a1a1aa;text-align:center;margin-bottom:0;">${footerText}</p>
      </div>`;
    }

    return { subject, html: body };
  } catch (err) {
    logger.error('Error compiling dynamic email template:', err);
    // Return original fallback
    return { subject: fallbackSubject, html: fallbackHtml };
  }
};

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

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

    const resendClient = getResendClient();
    if (!resendClient) {
      logger.warn('RESEND_API_KEY is missing. Email not sent, logging for debug:', { service: 'email', provider: 'resend' });
      logger.info(`To: ${recipients.join(', ')}, Subject: ${finalSubject}`);
      return { skipped: true, reason: 'RESEND_API_KEY_MISSING' };
    }

    const resendPayload = {
      from: getEmailFrom(),
      replyTo: cleanEnv(replyTo) || cleanEnv(process.env.EMAIL_REPLY_TO) || 'support@graxion.in',
      to: recipients,
      subject: finalSubject,
      ...(finalHtml ? { html: finalHtml } : {}),
      ...(text ? { text } : {}),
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
  welcome: (name) => ({
    subject: 'Welcome to Graxion Flow!',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Welcome, ${name}!</h2>
      <p>Your account has been created. Start by connecting your WhatsApp number.</p>
      <a href="${getFrontendUrl()}/dashboard" style="background:#25D366;color:white;padding:12px 24px;border-radius:6px;text-decoration:none">Go to Dashboard</a>
    </div>`,
  }),

  teamInviteNew: (email) => ({
    subject: 'You have been invited to join a workspace',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Welcome! You've been invited to join a workspace.</h2>
      <p>To accept the invitation and access your team's workspace, please create your account by clicking the button below:</p>
      <a href="${getFrontendUrl()}/signup?email=${encodeURIComponent(email)}" style="background:#25D366;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin-top:10px;">Sign Up & Accept Invite</a>
    </div>`,
  }),

  teamInviteExisting: (email) => ({
    subject: 'You have been added to a workspace',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Great news!</h2>
      <p>You have been added as a team member to a new workspace.</p>
      <p>You can now access it by logging into your account and switching workspaces from your dashboard.</p>
      <a href="${getFrontendUrl()}/dashboard" style="background:#25D366;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin-top:10px;">Go to Dashboard</a>
    </div>`,
  }),

  verifyEmail: (name, token) => ({
    subject: 'Verify your email',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Hi ${escapeHtml(name)}, verify your email</h2>
      <a href="${getFrontendUrl()}/verify-email?token=${token}" style="background:#25D366;color:white;padding:12px 24px;border-radius:6px;text-decoration:none">Verify Email</a>
      <p>Link expires in 24 hours.</p>
    </div>`,
  }),

  signupEmailOtp: (name, otpCode) => ({
    subject: `${otpCode} is your Graxion Flow verification code`,
    skipDynamicTemplate: true,
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:16px;padding:32px;color:#0f172a;background:#ffffff;">
      <p style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#2563eb;margin:0 0 8px;">Graxion Flow · Email Verification</p>
      <h2 style="margin:0 0 12px;font-size:22px;font-weight:800;color:#0f172a;">Verify your email address</h2>
      <p style="font-size:14px;line-height:1.6;color:#475569;margin:0 0 20px;">Hi ${escapeHtml(name || 'there')}, enter the 6-digit verification code below to confirm your email and complete your Graxion Flow signup:</p>
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:20px;text-align:center;margin:20px 0;">
        <span style="font-size:34px;font-weight:800;letter-spacing:10px;color:#0f172a;font-family:monospace;">${escapeHtml(otpCode)}</span>
      </div>
      <p style="font-size:13px;color:#64748b;margin:0 0 16px;">This code expires in <strong>10 minutes</strong>. If you did not try to create an account, you can safely ignore this email.</p>
      <hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0;"/>
      <p style="font-size:12px;color:#94a3b8;text-align:center;margin:0;">© ${new Date().getFullYear()} Graxion Flow · Automated Security Mail</p>
    </div>`,
  }),

  resetPassword: (name, token) => ({
    subject: 'Reset your password',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Hi ${name},</h2>
      <p>Click below to reset your password. Link expires in 1 hour.</p>
      <a href="${getFrontendUrl()}/reset-password?token=${token}" style="background:#ef4444;color:white;padding:12px 24px;border-radius:6px;text-decoration:none">Reset Password</a>
    </div>`,
  }),

  subscriptionConfirmed: (name, plan) => ({
    subject: 'Subscription Activated!',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Hi ${name}, your ${plan} plan is active!</h2>
      <p>You can now use all features. Thank you for subscribing.</p>
    </div>`,
  }),

  otpChallenge: (otpCode, ip) => ({
    subject: 'Security Alert: Login Verification Required',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto">
      <h2>Security Verification Required</h2>
      <p>We detected a suspicious login attempt from IP address: <strong>${ip}</strong></p>
      <p>To verify it's you, please use the following One-Time Password (OTP):</p>
      <div style="background:#f4f4f5;padding:20px;text-align:center;font-size:32px;letter-spacing:10px;font-weight:bold;color:#18181b;border-radius:12px;margin:24px 0;">
        ${otpCode}
      </div>
      <p style="color:#71717a;font-size:14px;">This code expires in 5 minutes. If this wasn't you, please reset your password immediately.</p>
    </div>`,
  }),

  roleAssignmentOtp: (otpCode, targetUserName, newRole) => ({
    subject: 'Action Required: Confirm User Role Assignment',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e4e4e7;border-radius:12px;padding:24px;">
      <h2 style="color:#18181b;">Confirm Role Change</h2>
      <p>You are about to change the role of <strong>${targetUserName}</strong> to <strong>${newRole.toUpperCase()}</strong>.</p>
      <p>To confirm this administrative action, please use the following verification code:</p>
      <div style="background:#f4f4f5;padding:20px;text-align:center;font-size:32px;letter-spacing:10px;font-weight:bold;color:#18181b;border-radius:12px;margin:24px 0;border:2px dashed #25D366;">
        ${otpCode}
      </div>
      <p style="color:#71717a;font-size:14px;">This code will expire in 10 minutes. If you did not initiate this request, please ignore this email.</p>
      <hr style="border:0;border-top:1px solid #e4e4e7;margin:24px 0;"/>
      <p style="font-size:12px;color:#a1a1aa;text-align:center;">Secure Admin Action • Graxion Flow</p>
    </div>`,
  }),

  adminSignupOtp: (otpCode, targetEmail) => ({
    subject: '🔒 Admin Authorization Code',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e4e4e7;border-radius:12px;padding:24px;color:#18181b;">
      <h2 style="color:#ef4444;margin-top:0;">Admin Approval Verification</h2>
      <p>You are attempting to approve a new administrator signup request: <strong>${targetEmail}</strong>.</p>
      <p>Please use the following dynamic verification code to complete this secure action:</p>
      <div style="background:#f4f4f5;padding:20px;text-align:center;font-size:32px;letter-spacing:5px;font-weight:bold;color:#18181b;border-radius:12px;margin:24px 0;border:2px dashed #ef4444;">
        ${otpCode}
      </div>
      <p style="color:#71717a;font-size:14px;">This security code will expire in 5 minutes. If you did not initiate this request, please contact system security immediately.</p>
      <hr style="border:0;border-top:1px solid #e4e4e7;margin:24px 0;"/>
      <p style="font-size:12px;color:#a1a1aa;text-align:center;">Secure Admin Action • Graxion Flow</p>
    </div>`,
  }),

  adminSignupApproved: (name, accessKey) => ({
    subject: '🎉 Admin Enrollment Approved',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e4e4e7;border-radius:12px;padding:24px;color:#18181b;">
      <h2 style="color:#25D366;margin-top:0;">Enrollment Approved!</h2>
      <p>Hi ${name},</p>
      <p>Your request to join the platform as a **System Administrator** has been approved.</p>
      <p>Your unique administrative credential details are below. Keep this key completely secure:</p>
      <div style="background:#f4f4f5;padding:16px;border-radius:8px;font-family:monospace;font-size:18px;text-align:center;margin:20px 0;border:1px dashed #25D366;color:#18181b;font-weight:bold;">
        Access Key: ${accessKey}
      </div>
      <p>You can now log in at the admin portal using your registered email and password.</p>
      <hr style="border:0;border-top:1px solid #e4e4e7;margin:24px 0;"/>
      <p style="font-size:12px;color:#a1a1aa;text-align:center;">Graxion Flow Security Team</p>
    </div>`,
  }),

  aiGenerationFailed: (agentName, platform, errorMsg, userMsg) => ({
    subject: '⚠️ AI Agent Generation Failed',
    html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e4e4e7;border-radius:12px;padding:24px;color:#18181b;">
      <h2 style="color:#ef4444;margin-top:0;">AI Generation Failed</h2>
      <p>Your AI agent <b>${agentName}</b> encountered a critical error while trying to reply to a user on ${platform}.</p>
      <div style="background:#f4f4f5;padding:16px;border-radius:8px;margin:20px 0;border-left:4px solid #ef4444;">
        <p style="margin-top:0;"><b>Error:</b> ${errorMsg}</p>
        <p style="margin-bottom:0;"><b>User Message:</b> ${userMsg}</p>
      </div>
      <p>The message was aborted to prevent sending an error to the user. Please check your API keys or agent configuration.</p>
      <hr style="border:0;border-top:1px solid #e4e4e7;margin:24px 0;"/>
      <p style="font-size:12px;color:#a1a1aa;text-align:center;">Automated System Alert</p>
    </div>`,
  }),
};

module.exports = { sendEmail, emailTemplates };
