const mongoose = require('mongoose');
const Broadcast = require('../models/Broadcast');
const Template = require('../models/Template');
const ContactGroup = require('../models/ContactGroup');
const Contact = require('../models/Contact');
const WhatsappAccount = require('../models/WhatsappAccount');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/AppError');
const { enqueueBroadcast } = require('../workers/broadcastWorker');

const normalizePhone = (raw) => {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const digits = String(raw).trim().replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
};

const parseManualPhones = (input) => {
  if (!input) return [];
  const list = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\n,;]+/)
      : [];
  const unique = new Set();
  for (const item of list) {
    const normalized = normalizePhone(item);
    if (normalized) {
      unique.add(normalized);
      if (unique.size >= 5000) break;
    }
  }
  return Array.from(unique);
};

exports.getAllBroadcasts = catchAsync(async (req, res, next) => {
  const orgId = req.organization?._id || req.user?.currentOrganization;
  const broadcasts = await Broadcast.find({ organization: orgId })
    .populate('template', 'name')
    .populate('contactGroup', 'name')
    .sort('-createdAt');
  res.status(200).json({ status: 'success', data: { broadcasts } });
});

exports.createBroadcast = catchAsync(async (req, res, next) => {
  const { name, scheduledAt } = req.body;
  const orgId = req.organization?._id || req.user?.currentOrganization;

  const templateId = req.body.template || req.body.templateId;
  const whatsappAccountId = req.body.whatsappAccountId || req.body.whatsappAccount;
  const rawGroup = req.body.contactGroup !== undefined ? req.body.contactGroup : req.body.contactGroupId;
  const rawRecipientMode = req.body.recipientMode;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return next(new AppError('Campaign name is required', 400));
  }
  if (!templateId || !mongoose.Types.ObjectId.isValid(templateId)) {
    return next(new AppError('Path `template` is required. Please select an approved template.', 400));
  }
  if (!whatsappAccountId || !mongoose.Types.ObjectId.isValid(whatsappAccountId)) {
    return next(new AppError('WhatsApp Account ID is required', 400));
  }

  const waAccount = await WhatsappAccount.findOne({ _id: whatsappAccountId, organization: orgId });
  if (!waAccount) {
    return next(new AppError('WhatsApp Account not found or does not belong to your organization', 404));
  }

  const templateDoc = await Template.findOne({ _id: templateId, organization: orgId });
  if (!templateDoc) {
    return next(new AppError('Selected template not found or does not belong to your organization', 404));
  }

  let recipientMode = ['all', 'group', 'manual'].includes(rawRecipientMode)
    ? rawRecipientMode
    : (rawGroup && rawGroup !== 'all' ? 'group' : 'all');

  let contactGroupId = null;
  let validSelectedContactIds = [];
  let validManualPhones = [];

  if (recipientMode === 'group') {
    if (!rawGroup || rawGroup === 'all' || !mongoose.Types.ObjectId.isValid(rawGroup)) {
      return next(new AppError('Please select a valid contact segment', 400));
    }
    const groupDoc = await ContactGroup.findOne({ _id: rawGroup, organization: orgId });
    if (!groupDoc) {
      return next(new AppError('Selected audience group not found or does not belong to your organization', 404));
    }
    contactGroupId = groupDoc._id;
  } else if (recipientMode === 'manual') {
    const rawIds = Array.isArray(req.body.selectedContactIds)
      ? req.body.selectedContactIds
      : Array.isArray(req.body.selectedContacts)
        ? req.body.selectedContacts
        : [];
    const candidateIds = Array.from(
      new Set(rawIds.map((id) => String(id || '').trim()).filter((id) => mongoose.Types.ObjectId.isValid(id)))
    ).slice(0, 5000);

    if (candidateIds.length > 0) {
      const owned = await Contact.find({ _id: { $in: candidateIds }, organization: orgId }).select('_id').lean();
      validSelectedContactIds = owned.map((c) => c._id);
    }

    validManualPhones = parseManualPhones(req.body.manualPhones);

    if (validSelectedContactIds.length === 0 && validManualPhones.length === 0) {
      return next(new AppError('Please select at least one contact or enter a valid phone number', 400));
    }
  }

  const broadcast = await Broadcast.create({
    organization: orgId,
    name: name.trim(),
    template: templateDoc._id,
    contactGroup: contactGroupId,
    recipientMode,
    selectedContacts: validSelectedContactIds,
    manualPhones: validManualPhones,
    scheduledAt: scheduledAt || null,
    whatsappAccountId: waAccount._id,
    status: scheduledAt ? 'SCHEDULED' : 'IN_PROGRESS',
  });

  if (scheduledAt) {
    const delayMs = new Date(scheduledAt).getTime() - Date.now();
    if (delayMs > 0) {
      await enqueueBroadcast(broadcast._id, templateDoc._id, contactGroupId, waAccount._id, delayMs);
    } else {
      await enqueueBroadcast(broadcast._id, templateDoc._id, contactGroupId, waAccount._id);
    }
  } else {
    await enqueueBroadcast(broadcast._id, templateDoc._id, contactGroupId, waAccount._id);
  }

  res.status(201).json({ status: 'success', data: { broadcast } });
});

exports.getBroadcast = catchAsync(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid broadcast ID', 400));
  }
  const broadcast = await Broadcast.findOne({ _id: req.params.id, organization: req.organization._id })
    .populate('template')
    .populate('contactGroup');
  if (!broadcast) return next(new AppError('Broadcast not found', 404));
  res.status(200).json({ status: 'success', data: { broadcast } });
});

exports.getBroadcastFailures = catchAsync(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid broadcast ID', 400));
  }
  const BroadcastMessage = require('../models/BroadcastMessage');
  const failures = await BroadcastMessage.find({
    broadcast: req.params.id,
    organization: req.organization._id,
    status: 'failed',
  }).select('phone errorReason createdAt');

  res.status(200).json({ status: 'success', data: { failures } });
});