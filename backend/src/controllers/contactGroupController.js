const mongoose = require('mongoose');
const ContactGroup = require('../models/ContactGroup');
const Contact = require('../models/Contact');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/AppError');

const getOrgId = (req) => req.organization?._id || req.user?.organization || req.user?.currentOrganization;

const normalizePhone = (raw) => {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const cleaned = String(raw).trim().replace(/[^\d+]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
};

const parseManualPhones = (input) => {
  if (!input) return [];
  const rawList = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\n,;]+/)
      : [];

  const unique = new Set();
  for (const item of rawList) {
    const normalized = normalizePhone(item);
    if (normalized) {
      unique.add(normalized);
      if (unique.size >= 5000) break;
    }
  }
  return Array.from(unique);
};

const resolveValidOrgContactIds = async (orgId, rawIds) => {
  if (!Array.isArray(rawIds) || rawIds.length === 0) return [];
  const validIds = Array.from(
    new Set(
      rawIds
        .map((id) => (typeof id === 'string' ? id.trim() : String(id || '')))
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  ).slice(0, 5000);

  if (validIds.length === 0) return [];

  const ownedContacts = await Contact.find({
    _id: { $in: validIds },
    organization: orgId,
  })
    .select('_id phone')
    .lean();

  return ownedContacts;
};

const computeUniqueCount = (ownedContacts, manualPhones) => {
  const phones = new Set();
  for (const c of ownedContacts) {
    const norm = normalizePhone(c.phone);
    if (norm) phones.add(norm);
  }
  for (const p of manualPhones) {
    const norm = normalizePhone(p);
    if (norm) phones.add(norm);
  }
  return Math.max(phones.size, ownedContacts.length);
};

exports.getAllGroups = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!orgId) return next(new AppError('Organization context missing', 400));

  const [groups, totalContacts] = await Promise.all([
    ContactGroup.find({ organization: orgId })
      .populate('contacts', '_id name phone optIn source tags')
      .sort('-createdAt')
      .lean(),
    Contact.countDocuments({ organization: orgId }),
  ]);

  // Keep counts accurate with currently existing contacts in each group
  const enrichedGroups = groups.map((g) => {
    const validContacts = Array.isArray(g.contacts) ? g.contacts.filter(Boolean) : [];
    const manualPhones = Array.isArray(g.manualPhones) ? g.manualPhones : [];
    const actualCount = computeUniqueCount(validContacts, manualPhones);
    return {
      ...g,
      contacts: validContacts,
      manualPhones,
      contactCount: actualCount,
    };
  });

  res.status(200).json({
    status: 'success',
    data: {
      groups: enrichedGroups,
      totalContacts,
    },
  });
});

exports.getGroup = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid segment ID', 400));
  }

  const group = await ContactGroup.findOne({ _id: req.params.id, organization: orgId })
    .populate('contacts', '_id name phone email optIn source tags')
    .lean();

  if (!group) return next(new AppError('Segment not found', 404));

  const validContacts = Array.isArray(group.contacts) ? group.contacts.filter(Boolean) : [];
  const manualPhones = Array.isArray(group.manualPhones) ? group.manualPhones : [];

  res.status(200).json({
    status: 'success',
    data: {
      group: {
        ...group,
        contacts: validContacts,
        manualPhones,
        contactCount: computeUniqueCount(validContacts, manualPhones),
      },
    },
  });
});

exports.createGroup = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!orgId) return next(new AppError('Organization context missing', 400));

  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) return next(new AppError('Segment name is required', 400));
  if (name.length > 100) return next(new AppError('Segment name must be 100 characters or less', 400));

  const description = typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 250) : '';
  const saveManualToContacts = Boolean(req.body.saveManualToContacts);

  const ownedContacts = await resolveValidOrgContactIds(orgId, req.body.contactIds || req.body.contacts);
  const manualPhones = parseManualPhones(req.body.manualPhones);

  const contactIdSet = new Set(ownedContacts.map((c) => c._id.toString()));
  const finalManualPhones = [];

  if (saveManualToContacts && manualPhones.length > 0) {
    // Upsert manual numbers as real contacts and link them directly to the segment
    for (const phone of manualPhones) {
      let existing = await Contact.findOne({ organization: orgId, phone }).select('_id phone');
      if (!existing) {
        existing = await Contact.create({
          organization: orgId,
          name: `WhatsApp ${phone.slice(-4)}`,
          phone,
          optIn: true,
          source: 'manual',
          tags: [name],
        });
      }
      contactIdSet.add(existing._id.toString());
    }
  } else {
    const existingPhones = new Set(ownedContacts.map((c) => normalizePhone(c.phone)).filter(Boolean));
    for (const phone of manualPhones) {
      if (!existingPhones.has(phone)) {
        finalManualPhones.push(phone);
      }
    }
  }

  const finalContactIds = Array.from(contactIdSet);
  const linkedContacts = finalContactIds.length > 0
    ? await Contact.find({ _id: { $in: finalContactIds }, organization: orgId }).select('_id phone').lean()
    : [];

  const contactCount = computeUniqueCount(linkedContacts, finalManualPhones);

  const created = await ContactGroup.create({
    organization: orgId,
    name,
    description,
    contacts: finalContactIds,
    manualPhones: finalManualPhones,
    contactCount,
  });

  const populated = await ContactGroup.findById(created._id)
    .populate('contacts', '_id name phone optIn source tags')
    .lean();

  res.status(201).json({ status: 'success', data: { group: populated } });
});

exports.updateGroup = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid segment ID', 400));
  }

  const existingGroup = await ContactGroup.findOne({ _id: req.params.id, organization: orgId });
  if (!existingGroup) return next(new AppError('Segment not found', 404));

  if (req.body.name !== undefined) {
    const trimmed = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!trimmed) return next(new AppError('Segment name cannot be empty', 400));
    if (trimmed.length > 100) return next(new AppError('Segment name must be 100 characters or less', 400));
    existingGroup.name = trimmed;
  }

  if (req.body.description !== undefined && typeof req.body.description === 'string') {
    existingGroup.description = req.body.description.trim().slice(0, 250);
  }

  const hasContactUpdate = req.body.contactIds !== undefined || req.body.contacts !== undefined;
  const hasManualUpdate = req.body.manualPhones !== undefined;
  const saveManualToContacts = Boolean(req.body.saveManualToContacts);

  let contactIdsToUse = existingGroup.contacts.map((id) => id.toString());
  if (hasContactUpdate) {
    const owned = await resolveValidOrgContactIds(orgId, req.body.contactIds || req.body.contacts);
    contactIdsToUse = owned.map((c) => c._id.toString());
  }

  let manualPhonesToUse = Array.isArray(existingGroup.manualPhones) ? existingGroup.manualPhones : [];
  if (hasManualUpdate) {
    const parsedManual = parseManualPhones(req.body.manualPhones);
    if (saveManualToContacts && parsedManual.length > 0) {
      const idSet = new Set(contactIdsToUse);
      for (const phone of parsedManual) {
        let existing = await Contact.findOne({ organization: orgId, phone }).select('_id phone');
        if (!existing) {
          existing = await Contact.create({
            organization: orgId,
            name: `WhatsApp ${phone.slice(-4)}`,
            phone,
            optIn: true,
            source: 'manual',
            tags: [existingGroup.name],
          });
        }
        idSet.add(existing._id.toString());
      }
      contactIdsToUse = Array.from(idSet);
      manualPhonesToUse = [];
    } else {
      manualPhonesToUse = parsedManual;
    }
  }

  // Deduplicate manual phones against linked contacts
  const linkedContacts = contactIdsToUse.length > 0
    ? await Contact.find({ _id: { $in: contactIdsToUse }, organization: orgId }).select('_id phone').lean()
    : [];
  const linkedPhoneSet = new Set(linkedContacts.map((c) => normalizePhone(c.phone)).filter(Boolean));
  const dedupedManualPhones = manualPhonesToUse.filter((p) => !linkedPhoneSet.has(normalizePhone(p)));

  existingGroup.contacts = linkedContacts.map((c) => c._id);
  existingGroup.manualPhones = dedupedManualPhones;
  existingGroup.contactCount = computeUniqueCount(linkedContacts, dedupedManualPhones);

  await existingGroup.save();

  const populated = await ContactGroup.findById(existingGroup._id)
    .populate('contacts', '_id name phone optIn source tags')
    .lean();

  res.status(200).json({ status: 'success', data: { group: populated } });
});

exports.deleteGroup = catchAsync(async (req, res, next) => {
  const orgId = getOrgId(req);
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new AppError('Invalid segment ID', 400));
  }

  const group = await ContactGroup.findOneAndDelete({ _id: req.params.id, organization: orgId });
  if (!group) return next(new AppError('Segment not found', 404));
  res.status(204).json({ status: 'success', data: null });
});