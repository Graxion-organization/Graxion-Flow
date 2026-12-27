const mongoose = require('mongoose');
const Contact = require('../models/Contact');
const ContactGroup = require('../models/ContactGroup');
const Conversation = require('../models/Conversation');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/AppError');
const csv = require('csv-parser');
const fs = require('fs');
const { parse } = require('json2csv');

const getOrgId = (req) => req.organization?._id || req.user?.organization || req.user?.currentOrganization;

const ALLOWED_CONTACT_FIELDS = ['name', 'phone', 'email', 'tags', 'customFields', 'optIn', 'source'];
const pickAllowedContactFields = (payload = {}) => {
  const safe = {};
  for (const key of ALLOWED_CONTACT_FIELDS) {
    if (payload[key] !== undefined) {
      safe[key] = payload[key];
    }
  }
  return safe;
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizePhone = (raw) => {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const digits = String(raw).trim().replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
};

exports.getAllContacts = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!orgId) return next(new AppError('Organization context missing', 400));

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const groupId = typeof req.query.groupId === 'string' ? req.query.groupId.trim() : '';

  const query = { organization: orgId };
  let groupManualPhones = [];

  if (groupId && groupId !== 'all') {
    if (!mongoose.Types.ObjectId.isValid(groupId)) {
      return next(new AppError('Invalid segment ID', 400));
    }
    const group = await ContactGroup.findOne({ _id: groupId, organization: orgId }).lean();
    if (!group) return next(new AppError('Segment not found', 404));

    const linkedIds = Array.isArray(group.contacts) ? group.contacts : [];
    groupManualPhones = Array.isArray(group.manualPhones) ? group.manualPhones : [];
    query._id = { $in: linkedIds };
  }

  if (search) {
    const safeRegex = escapeRegex(search);
    query.$or = [
      { name: { $regex: safeRegex, $options: 'i' } },
      { phone: { $regex: safeRegex, $options: 'i' } },
      { email: { $regex: safeRegex, $options: 'i' } },
      { tags: { $regex: safeRegex, $options: 'i' } },
    ];
  }

  const [contacts, total] = await Promise.all([
    Contact.find(query)
      .sort('-lastMessageAt -createdAt')
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Contact.countDocuments(query),
  ]);

  res.status(200).json({
    status: 'success',
    results: contacts.length,
    data: {
      contacts,
      manualPhones: groupManualPhones,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

exports.syncWhatsAppContacts = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!orgId) return next(new AppError('Organization context missing', 400));

  const conversations = await Conversation.find({
    organization: orgId,
    platform: 'whatsapp',
    $or: [
      { customerPhone: { $exists: true, $ne: '' } },
      { customerWaId: { $exists: true, $ne: '' } },
    ],
  })
    .select('customerName customerPhone customerWaId lastMessageAt tags')
    .sort('-lastMessageAt')
    .lean();

  const seenPhones = new Map();
  for (const conv of conversations) {
    const phone = normalizePhone(conv.customerPhone || conv.customerWaId);
    if (!phone) continue;
    if (!seenPhones.has(phone)) {
      seenPhones.set(phone, {
        name: (conv.customerName && conv.customerName.trim()) || `WhatsApp ${phone.slice(-4)}`,
        phone,
        lastMessageAt: conv.lastMessageAt || new Date(),
        tags: Array.isArray(conv.tags) ? conv.tags.filter((t) => typeof t === 'string' && t.trim()) : [],
      });
    }
  }

  if (seenPhones.size === 0) {
    return res.status(200).json({
      status: 'success',
      message: 'No WhatsApp conversation contacts found to sync.',
      data: { syncedCount: 0, newCount: 0, updatedCount: 0 },
    });
  }

  const ops = Array.from(seenPhones.values()).map((entry) => ({
    updateOne: {
      filter: { organization: orgId, phone: entry.phone },
      update: {
        $setOnInsert: {
          organization: orgId,
          phone: entry.phone,
          name: entry.name,
          optIn: true,
          source: 'whatsapp',
        },
        $set: {
          lastMessageAt: entry.lastMessageAt,
        },
        ...(entry.tags.length > 0 ? { $addToSet: { tags: { $each: entry.tags } } } : {}),
      },
      upsert: true,
    },
  }));

  const result = await Contact.bulkWrite(ops, { ordered: false });
  const newCount = result.upsertedCount || 0;
  const updatedCount = result.modifiedCount || 0;

  res.status(200).json({
    status: 'success',
    message: `Synced ${seenPhones.size} WhatsApp contacts (${newCount} new)`,
    data: {
      syncedCount: seenPhones.size,
      newCount,
      updatedCount,
    },
  });
});

exports.getContact = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid contact ID', 400));
  }
  const contact = await Contact.findOne({ _id: req.params.id, organization: orgId });
  if (!contact) return next(new AppError('Contact not found', 404));
  res.status(200).json({ status: 'success', data: { contact } });
});

exports.createContact = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!orgId) {
    return next(new AppError('Organization context missing. Please refresh or re-select organization.', 400));
  }
  const safeFields = pickAllowedContactFields(req.body);
  const normalizedPhone = normalizePhone(safeFields.phone);
  if (!normalizedPhone) {
    return next(new AppError('Please provide a valid phone number (7 to 15 digits with country code).', 400));
  }
  safeFields.phone = normalizedPhone;
  if (!safeFields.name || typeof safeFields.name !== 'string' || !safeFields.name.trim()) {
    safeFields.name = `WhatsApp ${normalizedPhone.slice(-4)}`;
  } else {
    safeFields.name = safeFields.name.trim();
  }
  if (!safeFields.source) safeFields.source = 'manual';

  const contact = await Contact.create({ ...safeFields, organization: orgId });
  res.status(201).json({ status: 'success', data: { contact } });
});

exports.updateContact = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid contact ID', 400));
  }
  const safeUpdates = pickAllowedContactFields(req.body);
  if (safeUpdates.phone !== undefined) {
    const normalizedPhone = normalizePhone(safeUpdates.phone);
    if (!normalizedPhone) return next(new AppError('Invalid phone number format', 400));
    safeUpdates.phone = normalizedPhone;
  }
  const contact = await Contact.findOneAndUpdate(
    { _id: req.params.id, organization: orgId },
    { $set: safeUpdates },
    { new: true, runValidators: true }
  );
  if (!contact) return next(new AppError('Contact not found', 404));
  res.status(200).json({ status: 'success', data: { contact } });
});

exports.deleteContact = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid contact ID', 400));
  }
  const contact = await Contact.findOneAndDelete({ _id: req.params.id, organization: orgId });
  if (!contact) return next(new AppError('Contact not found', 404));

  // Keep group memberships clean when a contact is deleted
  await ContactGroup.updateMany(
    { organization: orgId, contacts: contact._id },
    { $pull: { contacts: contact._id } }
  );

  res.status(204).json({ status: 'success', data: null });
});

exports.importContacts = catchAsync(async (req, res, next) => {
  if (!req.file) return next(new AppError('Please upload a CSV file', 400));
  const orgId = getOrgId(req);
  if (!orgId) {
    return next(new AppError('Organization context missing.', 400));
  }

  const results = [];
  fs.createReadStream(req.file.path)
    .pipe(csv())
    .on('data', (data) => results.push(data))
    .on('end', async () => {
      try {
        const ops = results
          .map((row) => {
            const phone = normalizePhone(row.phone);
            if (!phone) return null;
            const fields = pickAllowedContactFields(row);
            fields.phone = phone;
            if (!fields.name || !String(fields.name).trim()) {
              fields.name = `Contact ${phone.slice(-4)}`;
            }
            if (!fields.source) fields.source = 'csv';
            return {
              updateOne: {
                filter: { organization: orgId, phone },
                update: { $set: { ...fields, organization: orgId } },
                upsert: true,
              },
            };
          })
          .filter(Boolean);

        if (ops.length === 0) {
          fs.unlinkSync(req.file.path);
          return next(new AppError('No valid phone numbers found in CSV', 400));
        }

        const result = await Contact.bulkWrite(ops);
        fs.unlinkSync(req.file.path);

        res.status(200).json({
          status: 'success',
          message: `Imported ${result.upsertedCount + result.modifiedCount} contacts`,
        });
      } catch (err) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
        return next(new AppError('Import failed: ' + err.message, 500));
      }
    });
});

exports.exportContacts = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  const contacts = await Contact.find({ organization: orgId }).lean();

  if (!contacts.length) return next(new AppError('No contacts to export', 404));

  const csvData = parse(contacts, { fields: ['name', 'phone', 'email', 'optIn', 'createdAt'] });

  res.header('Content-Type', 'text/csv');
  res.attachment('contacts.csv');
  return res.send(csvData);
});