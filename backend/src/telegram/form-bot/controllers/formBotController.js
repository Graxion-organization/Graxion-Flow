const mongoose = require('mongoose');
const AppError = require('../../../utils/AppError');
const TelegramAccount = require('../../../models/TelegramAccount');
const FormBotConfiguration = require('../models/FormBotConfiguration');
const FormBotForm = require('../models/FormBotForm');
const FormBotSubmission = require('../models/FormBotSubmission');
const FormBotSession = require('../models/FormBotSession');
const FormBotActivityLog = require('../models/FormBotActivityLog');
const { FIELD_TYPES, FORM_STATUSES, SUBMISSION_STATUSES } = require('../utils/formBotConstants');
const {
  sanitizeSlug,
  normalizeCommand,
  validateAndNormalizeFields,
} = require('../validators/formBotValidators');
const { buildSubmissionsCsv } = require('../utils/formBotCsv');
const { logFormBotActivity } = require('../services/formBotActivityService');

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(String(id || ''));

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function getOrCreateConfig(orgId) {
  try {
    return await FormBotConfiguration.findOneAndUpdate(
      { organization: orgId },
      { $setOnInsert: { organization: orgId } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await FormBotConfiguration.findOne({ organization: orgId });
      if (existing) return existing;
    }
    throw err;
  }
}

exports.getMeta = async (req, res) => {
  res.status(200).json({
    status: 'success',
    data: { fieldTypes: FIELD_TYPES },
  });
};

exports.listConnectedBots = async (req, res, next) => {
  try {
    // Reuses existing TelegramAccount connection WITHOUT returning botToken
    const bots = await TelegramAccount.find({ organization: req.organization._id })
      .select('_id botUsername botName botPhotoUrl status isActive createdAt')
      .sort({ createdAt: -1 });
    res.status(200).json({
      status: 'success',
      data: { bots },
    });
  } catch (err) {
    next(err);
  }
};

exports.getOverview = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const [config, totalForms, publishedForms, totalSubmissions, activeSessions, connectedBots, recentSubmissions] =
      await Promise.all([
        getOrCreateConfig(orgId),
        FormBotForm.countDocuments({ organization: orgId }),
        FormBotForm.countDocuments({ organization: orgId, status: 'published' }),
        FormBotSubmission.countDocuments({ organization: orgId }),
        FormBotSession.countDocuments({
          organization: orgId,
          status: { $in: ['collecting', 'confirming'] },
          expiresAt: { $gt: new Date() },
        }),
        TelegramAccount.countDocuments({ organization: orgId, status: 'connected', isActive: true }),
        FormBotSubmission.find({ organization: orgId })
          .select('formId formTitle telegramUsername telegramFirstName telegramUserId status submittedAt')
          .sort({ submittedAt: -1 })
          .limit(5)
          .lean(),
      ]);

    res.status(200).json({
      status: 'success',
      data: {
        stats: {
          totalForms,
          publishedForms,
          totalSubmissions,
          activeSessions,
          connectedBots,
          botEnabled: Boolean(config.enabled),
        },
        config,
        recentSubmissions,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.getConfig = async (req, res, next) => {
  try {
    const config = await getOrCreateConfig(req.organization._id);
    res.status(200).json({
      status: 'success',
      data: { config },
    });
  } catch (err) {
    next(err);
  }
};

exports.updateConfig = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const config = await getOrCreateConfig(orgId);
    const body = req.body || {};

    if (body.telegramAccount !== undefined) {
      if (body.telegramAccount === null || body.telegramAccount === '') {
        config.telegramAccount = null;
      } else {
        if (!isValidObjectId(body.telegramAccount)) {
          return next(new AppError('Invalid Telegram bot selection.', 400));
        }
        const exists = await TelegramAccount.findOne({ _id: body.telegramAccount, organization: orgId }).select('_id');
        if (!exists) {
          return next(new AppError('Selected Telegram bot was not found in this workspace.', 404));
        }
        config.telegramAccount = exists._id;
      }
    }

    if (body.defaultFormId !== undefined) {
      if (body.defaultFormId === null || body.defaultFormId === '') {
        config.defaultFormId = null;
      } else if (isValidObjectId(body.defaultFormId)) {
        const f = await FormBotForm.findOne({ _id: body.defaultFormId, organization: orgId }).select('_id');
        config.defaultFormId = f ? f._id : null;
      }
    }

    if (typeof body.enabled === 'boolean') config.enabled = body.enabled;
    if (typeof body.formOnlyMode === 'boolean') {
      config.formOnlyMode = body.formOnlyMode;
      if (body.formOnlyMode && body.enabled === undefined) {
        config.enabled = true;
      }
    }
    if (typeof body.entryCommand === 'string') {
      config.entryCommand = normalizeCommand(body.entryCommand) || '/forms';
    }
    if (typeof body.welcomeMessage === 'string') {
      config.welcomeMessage = body.welcomeMessage.slice(0, 1000);
    }
    if (typeof body.cancelMessage === 'string') {
      config.cancelMessage = body.cancelMessage.slice(0, 500);
    }
    if (typeof body.restartMessage === 'string') {
      config.restartMessage = body.restartMessage.slice(0, 500);
    }
    if (typeof body.fallbackInvalidMessage === 'string') {
      config.fallbackInvalidMessage = body.fallbackInvalidMessage.slice(0, 500);
    }
    if (body.sessionTimeoutMinutes !== undefined) {
      const n = Number(body.sessionTimeoutMinutes);
      if (Number.isFinite(n)) {
        config.sessionTimeoutMinutes = Math.min(1440, Math.max(5, Math.round(n)));
      }
    }
    if (typeof body.allowMultipleSubmissions === 'boolean') {
      config.allowMultipleSubmissions = body.allowMultipleSubmissions;
    }
    if (typeof body.notifyChatId === 'string') {
      config.notifyChatId = body.notifyChatId.trim().replace(/[^0-9-]/g, '').slice(0, 64);
    }

    config.updatedBy = req.user._id;
    await config.save();

    await logFormBotActivity({
      organization: orgId,
      telegramAccount: config.telegramAccount,
      actorUserId: req.user._id,
      action: 'config_updated',
      message: `Form Bot settings updated (${config.enabled ? 'Enabled' : 'Disabled'}, form-only: ${config.formOnlyMode ? 'ON' : 'OFF'}, entry: ${config.entryCommand})`,
    });

    res.status(200).json({
      status: 'success',
      data: { config },
    });
  } catch (err) {
    next(err);
  }
};

exports.listForms = async (req, res, next) => {
  try {
    const query = { organization: req.organization._id };
    if (req.query.status && FORM_STATUSES.includes(String(req.query.status))) {
      query.status = String(req.query.status);
    }
    if (req.query.search && typeof req.query.search === 'string') {
      const re = new RegExp(escapeRegex(req.query.search.trim().slice(0, 64)), 'i');
      query.$or = [{ title: re }, { description: re }, { triggerCommand: re }];
    }

    const forms = await FormBotForm.find(query)
      .populate({ path: 'telegramAccount', select: 'botUsername botName status' })
      .sort({ updatedAt: -1 });

    res.status(200).json({
      status: 'success',
      data: { forms },
    });
  } catch (err) {
    next(err);
  }
};

exports.getForm = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid form ID.', 400));
    const form = await FormBotForm.findOne({
      _id: req.params.id,
      organization: req.organization._id,
    }).populate({ path: 'telegramAccount', select: 'botUsername botName status' });
    if (!form) return next(new AppError('Form not found.', 404));

    res.status(200).json({ status: 'success', data: { form } });
  } catch (err) {
    next(err);
  }
};

exports.createForm = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const body = req.body || {};
    const title = String(body.title || '').trim().slice(0, 120);
    if (!title) return next(new AppError('Form title is required.', 400));

    let telegramAccountId = null;
    if (body.telegramAccount) {
      if (!isValidObjectId(body.telegramAccount)) {
        return next(new AppError('Invalid Telegram bot reference.', 400));
      }
      const bot = await TelegramAccount.findOne({ _id: body.telegramAccount, organization: orgId }).select('_id');
      if (!bot) return next(new AppError('Selected Telegram bot not found in this workspace.', 404));
      telegramAccountId = bot._id;
    }

    const baseSlug = sanitizeSlug(body.slug || title, 'form');
    let slug = baseSlug;
    let counter = 2;
    // Ensure unique slug per organization
    while (await FormBotForm.exists({ organization: orgId, slug })) {
      slug = `${baseSlug.slice(0, 66)}-${counter}`;
      counter += 1;
    }

    const fieldCheck = validateAndNormalizeFields(body.fields || []);
    if (!fieldCheck.valid) return next(new AppError(fieldCheck.error, 400));

    const status = body.status === 'published' && fieldCheck.fields.length > 0 ? 'published' : 'draft';

    const form = await FormBotForm.create({
      organization: orgId,
      createdBy: req.user._id,
      telegramAccount: telegramAccountId,
      title,
      slug,
      description: String(body.description || '').trim().slice(0, 600),
      triggerCommand: normalizeCommand(body.triggerCommand || ''),
      welcomeMessage: String(body.welcomeMessage || 'Please answer a few quick questions to complete this form.').slice(0, 1000),
      confirmationMessage: String(body.confirmationMessage || 'Thank you! Your submission has been received.').slice(0, 1000),
      showSummaryBeforeSubmit: body.showSummaryBeforeSubmit !== false,
      allowMultipleSubmissions: body.allowMultipleSubmissions !== false,
      status,
      publishedAt: status === 'published' ? new Date() : null,
      fields: fieldCheck.fields,
    });

    await logFormBotActivity({
      organization: orgId,
      telegramAccount: form.telegramAccount,
      formId: form._id,
      actorUserId: req.user._id,
      action: 'form_created',
      message: `Created form "${form.title}" (${form.fields.length} field${form.fields.length === 1 ? '' : 's'})`,
    });

    res.status(201).json({ status: 'success', data: { form } });
  } catch (err) {
    next(err);
  }
};

exports.updateForm = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid form ID.', 400));
    const orgId = req.organization._id;
    const form = await FormBotForm.findOne({ _id: req.params.id, organization: orgId });
    if (!form) return next(new AppError('Form not found.', 404));

    const body = req.body || {};

    if (body.title !== undefined) {
      const title = String(body.title || '').trim().slice(0, 120);
      if (!title) return next(new AppError('Form title cannot be empty.', 400));
      form.title = title;
    }

    if (body.telegramAccount !== undefined) {
      if (body.telegramAccount === null || body.telegramAccount === '') {
        form.telegramAccount = null;
      } else {
        if (!isValidObjectId(body.telegramAccount)) return next(new AppError('Invalid Telegram bot reference.', 400));
        const bot = await TelegramAccount.findOne({ _id: body.telegramAccount, organization: orgId }).select('_id');
        if (!bot) return next(new AppError('Selected Telegram bot not found in this workspace.', 404));
        form.telegramAccount = bot._id;
      }
    }

    if (typeof body.description === 'string') form.description = body.description.trim().slice(0, 600);
    if (typeof body.triggerCommand === 'string') form.triggerCommand = normalizeCommand(body.triggerCommand);
    if (typeof body.welcomeMessage === 'string') form.welcomeMessage = body.welcomeMessage.slice(0, 1000);
    if (typeof body.confirmationMessage === 'string') form.confirmationMessage = body.confirmationMessage.slice(0, 1000);
    if (typeof body.showSummaryBeforeSubmit === 'boolean') form.showSummaryBeforeSubmit = body.showSummaryBeforeSubmit;
    if (typeof body.allowMultipleSubmissions === 'boolean') form.allowMultipleSubmissions = body.allowMultipleSubmissions;

    if (body.fields !== undefined) {
      const fieldCheck = validateAndNormalizeFields(body.fields);
      if (!fieldCheck.valid) return next(new AppError(fieldCheck.error, 400));
      form.fields = fieldCheck.fields;
      if (form.status === 'published' && form.fields.length === 0) {
        form.status = 'draft';
        form.publishedAt = null;
      }
    }

    await form.save();

    await logFormBotActivity({
      organization: orgId,
      telegramAccount: form.telegramAccount,
      formId: form._id,
      actorUserId: req.user._id,
      action: 'form_updated',
      message: `Updated form "${form.title}"`,
    });

    res.status(200).json({ status: 'success', data: { form } });
  } catch (err) {
    next(err);
  }
};

exports.togglePublish = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid form ID.', 400));
    const orgId = req.organization._id;
    const form = await FormBotForm.findOne({ _id: req.params.id, organization: orgId });
    if (!form) return next(new AppError('Form not found.', 404));

    const targetStatus =
      req.body?.status && ['draft', 'published', 'archived'].includes(req.body.status)
        ? req.body.status
        : form.status === 'published'
          ? 'draft'
          : 'published';

    if (targetStatus === 'published' && (!Array.isArray(form.fields) || form.fields.length === 0)) {
      return next(new AppError('Add at least one field before publishing this form.', 400));
    }

    form.status = targetStatus;
    form.publishedAt = targetStatus === 'published' ? new Date() : form.publishedAt;
    await form.save();

    await logFormBotActivity({
      organization: orgId,
      telegramAccount: form.telegramAccount,
      formId: form._id,
      actorUserId: req.user._id,
      action: targetStatus === 'published' ? 'form_published' : 'form_unpublished',
      message:
        targetStatus === 'published'
          ? `Published form "${form.title}"`
          : `Unpublished form "${form.title}" (status: ${targetStatus})`,
    });

    res.status(200).json({ status: 'success', data: { form } });
  } catch (err) {
    next(err);
  }
};

exports.duplicateForm = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid form ID.', 400));
    const orgId = req.organization._id;
    const source = await FormBotForm.findOne({ _id: req.params.id, organization: orgId }).lean();
    if (!source) return next(new AppError('Form not found.', 404));

    const baseSlug = sanitizeSlug(`${source.slug}-copy`, 'form-copy');
    let slug = baseSlug;
    let counter = 2;
    while (await FormBotForm.exists({ organization: orgId, slug })) {
      slug = `${baseSlug.slice(0, 66)}-${counter}`;
      counter += 1;
    }

    const copy = await FormBotForm.create({
      organization: orgId,
      createdBy: req.user._id,
      telegramAccount: source.telegramAccount || null,
      title: `${source.title} (Copy)`.slice(0, 120),
      slug,
      description: source.description || '',
      triggerCommand: '',
      welcomeMessage: source.welcomeMessage,
      confirmationMessage: source.confirmationMessage,
      showSummaryBeforeSubmit: source.showSummaryBeforeSubmit,
      allowMultipleSubmissions: source.allowMultipleSubmissions,
      status: 'draft',
      fields: source.fields || [],
      submissionCount: 0,
    });

    await logFormBotActivity({
      organization: orgId,
      telegramAccount: copy.telegramAccount,
      formId: copy._id,
      actorUserId: req.user._id,
      action: 'form_created',
      message: `Duplicated form "${source.title}" into "${copy.title}"`,
    });

    res.status(201).json({ status: 'success', data: { form: copy } });
  } catch (err) {
    next(err);
  }
};

exports.deleteForm = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid form ID.', 400));
    const orgId = req.organization._id;
    const form = await FormBotForm.findOneAndDelete({ _id: req.params.id, organization: orgId });
    if (!form) return next(new AppError('Form not found.', 404));

    await Promise.all([
      FormBotSession.deleteMany({ organization: orgId, formId: form._id }),
      FormBotSubmission.deleteMany({ organization: orgId, formId: form._id }),
    ]);

    await logFormBotActivity({
      organization: orgId,
      telegramAccount: form.telegramAccount,
      actorUserId: req.user._id,
      action: 'form_deleted',
      message: `Deleted form "${form.title}"`,
    });

    res.status(200).json({ status: 'success', data: null });
  } catch (err) {
    next(err);
  }
};

exports.listSubmissions = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const query = { organization: orgId };

    if (req.query.formId && isValidObjectId(req.query.formId)) {
      query.formId = req.query.formId;
    }
    if (req.query.status && SUBMISSION_STATUSES.includes(String(req.query.status))) {
      query.status = String(req.query.status);
    }
    if (req.query.search && typeof req.query.search === 'string') {
      const re = new RegExp(escapeRegex(req.query.search.trim().slice(0, 64)), 'i');
      query.$or = [
        { formTitle: re },
        { telegramUsername: re },
        { telegramFirstName: re },
        { telegramUserId: re },
        { 'answers.displayValue': re },
      ];
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const skip = (page - 1) * limit;

    const [submissions, total] = await Promise.all([
      FormBotSubmission.find(query).sort({ submittedAt: -1 }).skip(skip).limit(limit).lean(),
      FormBotSubmission.countDocuments(query),
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        submissions,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.updateSubmissionStatus = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid submission ID.', 400));
    const orgId = req.organization._id;
    const update = {};
    if (req.body?.status && SUBMISSION_STATUSES.includes(String(req.body.status))) {
      update.status = String(req.body.status);
    }
    if (typeof req.body?.notes === 'string') {
      update.notes = req.body.notes.slice(0, 1000);
    }

    const submission = await FormBotSubmission.findOneAndUpdate(
      { _id: req.params.id, organization: orgId },
      { $set: update },
      { new: true }
    );
    if (!submission) return next(new AppError('Submission not found.', 404));

    res.status(200).json({ status: 'success', data: { submission } });
  } catch (err) {
    next(err);
  }
};

exports.deleteSubmission = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) return next(new AppError('Invalid submission ID.', 400));
    const orgId = req.organization._id;
    const submission = await FormBotSubmission.findOneAndDelete({ _id: req.params.id, organization: orgId });
    if (!submission) return next(new AppError('Submission not found.', 404));

    await FormBotForm.updateOne(
      { _id: submission.formId, submissionCount: { $gt: 0 } },
      { $inc: { submissionCount: -1 } }
    );

    res.status(200).json({ status: 'success', data: null });
  } catch (err) {
    next(err);
  }
};

exports.exportSubmissionsCsv = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const query = { organization: orgId };
    let form = null;

    if (req.query.formId && isValidObjectId(req.query.formId)) {
      query.formId = req.query.formId;
      form = await FormBotForm.findOne({ _id: req.query.formId, organization: orgId }).lean();
    }
    if (req.query.status && SUBMISSION_STATUSES.includes(String(req.query.status))) {
      query.status = String(req.query.status);
    }

    const submissions = await FormBotSubmission.find(query).sort({ submittedAt: -1 }).limit(5000).lean();
    const csv = buildSubmissionsCsv({ submissions, form });

    await logFormBotActivity({
      organization: orgId,
      formId: form?._id || null,
      actorUserId: req.user._id,
      action: 'submission_exported',
      message: `Exported ${submissions.length} submission(s) to CSV${form ? ` for "${form.title}"` : ''}`,
    });

    const fileSlug = form ? sanitizeSlug(form.slug, 'form') : 'all-forms';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="telegram-form-bot-${fileSlug}.csv"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

exports.listActivityLogs = async (req, res, next) => {
  try {
    const orgId = req.organization._id;
    const query = { organization: orgId };
    if (req.query.action && typeof req.query.action === 'string') {
      query.action = req.query.action.trim().slice(0, 64);
    }
    if (req.query.formId && isValidObjectId(req.query.formId)) {
      query.formId = req.query.formId;
    }

    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const logs = await FormBotActivityLog.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    res.status(200).json({
      status: 'success',
      data: { logs },
    });
  } catch (err) {
    next(err);
  }
};
