const mongoose = require('mongoose');

const formBotSessionSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    telegramAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TelegramAccount',
      required: true,
      index: true,
    },
    formId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FormBotForm',
      required: true,
      index: true,
    },
    chatId: {
      type: String,
      required: true,
      index: true,
    },
    telegramUserId: {
      type: String,
      required: true,
      index: true,
    },
    telegramUsername: {
      type: String,
      default: '',
    },
    telegramFirstName: {
      type: String,
      default: '',
    },
    currentStepIndex: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['collecting', 'confirming', 'completed', 'cancelled'],
      default: 'collecting',
      index: true,
    },
    answers: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    multiSelectDraft: {
      type: [String],
      default: [],
    },
    lastUpdateId: {
      type: String,
      default: '',
    },
    lastMessageId: {
      type: Number,
      default: null,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true }
);

formBotSessionSchema.index(
  { organization: 1, telegramAccount: 1, telegramUserId: 1, formId: 1 },
  { unique: true }
);

module.exports =
  mongoose.models.FormBotSession || mongoose.model('FormBotSession', formBotSessionSchema);
