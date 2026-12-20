const { Queue, Worker } = require('bullmq');
const { redis } = require('../config/redis');
const logger = require('../utils/logger');
const Broadcast = require('../models/Broadcast');
const Contact = require('../models/Contact');
const ContactGroup = require('../models/ContactGroup');
const WhatsAppService = require('../services/whatsappService');

const BROADCAST_QUEUE_NAME = 'broadcast-jobs';

const broadcastQueue = new Queue(BROADCAST_QUEUE_NAME, {
  connection: redis,
});

broadcastQueue.on('error', (err) => {
  logger.error(`[BullMQ] Broadcast queue connection error: ${err.message}`, {
    service: 'bullmq',
    provider: 'redis',
    queueName: BROADCAST_QUEUE_NAME,
    stage: 'queue_connection',
  });
});

const normalizePhone = (raw) => {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const digits = String(raw).trim().replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
};

const enqueueBroadcast = async (broadcastId, templateId, contactGroupId, whatsappAccountId, delayMs = 0) => {
  await broadcastQueue.add('send-broadcast', {
    broadcastId,
    templateId,
    contactGroupId,
    whatsappAccountId,
  }, { delay: delayMs });
};

const resolveBroadcastRecipients = async (broadcast, contactGroupId) => {
  const recipientMap = new Map();

  const addContactDoc = (contact) => {
    const phone = normalizePhone(contact?.phone);
    if (!phone || recipientMap.has(phone)) return;
    recipientMap.set(phone, {
      phone,
      name: contact.name || 'Customer',
      email: contact.email || '',
      customFields: contact.customFields,
    });
  };

  const addManualPhone = (rawPhone) => {
    const phone = normalizePhone(rawPhone);
    if (!phone || recipientMap.has(phone)) return;
    recipientMap.set(phone, {
      phone,
      name: 'Customer',
      email: '',
      customFields: null,
    });
  };

  const mode = broadcast.recipientMode || (contactGroupId && contactGroupId !== 'all' ? 'group' : 'all');

  if (mode === 'manual') {
    const selectedIds = Array.isArray(broadcast.selectedContacts) ? broadcast.selectedContacts : [];
    if (selectedIds.length > 0) {
      const contacts = await Contact.find({
        _id: { $in: selectedIds },
        organization: broadcast.organization,
      });
      contacts.forEach(addContactDoc);
    }
    const manualPhones = Array.isArray(broadcast.manualPhones) ? broadcast.manualPhones : [];
    manualPhones.forEach(addManualPhone);
    return Array.from(recipientMap.values());
  }

  if (mode === 'group' && contactGroupId && contactGroupId !== 'all') {
    const group = await ContactGroup.findOne({
      _id: contactGroupId,
      organization: broadcast.organization,
    }).lean();

    if (group) {
      const linkedIds = Array.isArray(group.contacts) ? group.contacts : [];
      if (linkedIds.length > 0) {
        const contacts = await Contact.find({
          _id: { $in: linkedIds },
          organization: broadcast.organization,
        });
        contacts.forEach(addContactDoc);
      }

      const groupManualPhones = Array.isArray(group.manualPhones) ? group.manualPhones : [];
      groupManualPhones.forEach(addManualPhone);

      // Safe legacy fallback if an older group only stored tag filters
      if (linkedIds.length === 0 && groupManualPhones.length === 0 && group.filterCriteria) {
        const safeTags = Array.isArray(group.filterCriteria.tags)
          ? group.filterCriteria.tags.filter((t) => typeof t === 'string')
          : typeof group.filterCriteria.tags === 'string'
            ? [group.filterCriteria.tags]
            : [];
        if (safeTags.length > 0) {
          const taggedContacts = await Contact.find({
            organization: broadcast.organization,
            tags: { $in: safeTags },
          });
          taggedContacts.forEach(addContactDoc);
        }
      }
    }
    return Array.from(recipientMap.values());
  }

  // Default: all opted-in organization contacts
  const allContacts = await Contact.find({
    organization: broadcast.organization,
    optIn: { $ne: false },
  });
  allContacts.forEach(addContactDoc);
  return Array.from(recipientMap.values());
};

const broadcastWorker = new Worker(BROADCAST_QUEUE_NAME, async (job) => {
  const { broadcastId, templateId, contactGroupId, whatsappAccountId } = job.data;

  logger.info(`[BullMQ] Starting broadcast job ${broadcastId}`);

  try {
    const broadcast = await Broadcast.findById(broadcastId);
    if (!broadcast) throw new Error('Broadcast not found');

    broadcast.status = 'IN_PROGRESS';
    await broadcast.save();

    const WhatsappAccount = require('../models/WhatsappAccount');
    const waAccount = await WhatsappAccount.findById(whatsappAccountId).select('+accessToken');
    if (!waAccount) throw new Error('WhatsApp Account not found');

    const { safeDecrypt } = require('../utils/encryption');
    const waService = new WhatsAppService(safeDecrypt(waAccount.accessToken), waAccount.phoneNumberId);

    const Template = require('../models/Template');
    const template = await Template.findById(templateId);
    if (!template) throw new Error('Template not found');

    if (waAccount.organization.toString() !== broadcast.organization.toString()) {
      throw new Error('SECURITY VIOLATION: WhatsApp Account does not belong to the broadcast organization.');
    }
    if (template.organization.toString() !== broadcast.organization.toString()) {
      throw new Error('SECURITY VIOLATION: Template does not belong to the broadcast organization.');
    }

    const recipients = await resolveBroadcastRecipients(broadcast, contactGroupId || broadcast.contactGroup);

    const BroadcastMessage = require('../models/BroadcastMessage');
    let sent = 0;
    let failed = 0;
    let broadcastMessagesBatch = [];
    const BATCH_SIZE = 50;

    for (const recipient of recipients) {
      try {
        let messageComponents = [];
        if (template.components && Array.isArray(template.components)) {
          template.components.forEach((comp) => {
            if (comp.type && typeof comp.text === 'string') {
              const matches = comp.text.match(/\{\{(\d+)\}\}/g);
              if (matches && matches.length > 0) {
                let maxVar = 0;
                matches.forEach((m) => {
                  const num = parseInt(m.replace(/[{}]/g, ''), 10);
                  if (num > maxVar) maxVar = num;
                });

                const parameters = [];
                for (let i = 1; i <= maxVar; i++) {
                  let val = '';
                  if (i === 1) val = recipient.name || 'Customer';
                  else if (i === 2) val = recipient.email || recipient.phone || 'User';
                  else val = recipient.customFields?.get?.(`var${i}`) || `Value ${i}`;

                  parameters.push({ type: 'text', text: val });
                }

                messageComponents.push({
                  type: comp.type.toLowerCase(),
                  parameters,
                });
              }
            }
          });
        }

        const result = await waService.sendTemplateMessage(
          recipient.phone,
          template.name,
          template.language,
          messageComponents
        );
        const messageId = result?.messages?.[0]?.id;

        if (messageId) {
          broadcastMessagesBatch.push({
            broadcast: broadcast._id,
            organization: broadcast.organization,
            messageId,
            phone: recipient.phone,
            status: 'sent',
          });
        }

        if (broadcastMessagesBatch.length >= BATCH_SIZE) {
          await BroadcastMessage.insertMany(broadcastMessagesBatch);
          broadcastMessagesBatch = [];
        }

        sent++;
      } catch (err) {
        logger.error(`Broadcast failed for ${recipient.phone}: ${err.message}`);
        broadcastMessagesBatch.push({
          broadcast: broadcast._id,
          organization: broadcast.organization,
          phone: recipient.phone,
          status: 'failed',
          errorReason: err.message,
        });
        failed++;
      }

      // Rate limiting to respect Meta APIs (50 msgs / sec)
      await new Promise((r) => setTimeout(r, 20));
    }

    if (broadcastMessagesBatch.length > 0) {
      await BroadcastMessage.insertMany(broadcastMessagesBatch);
    }

    broadcast.status = 'COMPLETED';
    broadcast.sentCount = sent;
    broadcast.failedCount = failed;
    await broadcast.save();

    logger.info(`[BullMQ] Broadcast ${broadcastId} completed. Sent: ${sent}, Failed: ${failed}`);
  } catch (err) {
    logger.error(`[BullMQ] Broadcast failed: ${err.message}`);
    await Broadcast.findByIdAndUpdate(broadcastId, { status: 'FAILED' });
  }
}, {
  connection: redis,
  concurrency: 2,
  stalledInterval: 300000,
  metrics: { maxDataPoints: 0 },
});

broadcastWorker.on('error', (err) => {
  logger.error(`[BullMQ] Broadcast worker connection error: ${err.message}`, {
    service: 'bullmq',
    provider: 'redis',
    queueName: BROADCAST_QUEUE_NAME,
    stage: 'worker_connection',
  });
});

module.exports = {
  broadcastQueue,
  broadcastWorker,
  enqueueBroadcast,
};
