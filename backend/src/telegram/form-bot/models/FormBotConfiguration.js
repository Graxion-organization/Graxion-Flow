const mongoose = require('mongoose');

const formBotConfigurationSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      unique: true,
      index: true,
    },
    telegramAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TelegramAccount',
      default: null,
    },
    enabled: {
      type: Boolean,
      default: false,
    },
    formOnlyMode: {
      type: Boolean,
      default: false,
    },
    entryCommand: {
      type: String,
      default: '/forms',
      trim: true,
      maxlength: 40,
    },
    welcomeMessage: {
      type: String,
      default: 'Welcome! Please choose a form below to get started.',
      maxlength: 1000,
    },
    defaultFormId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FormBotForm',
      default: null,
    },
    cancelMessage: {
      type: String,
      default: 'Form cancelled. Send your form command anytime to start again.',
      maxlength: 500,
    },
    restartMessage: {
      type: String,
      default: 'Restarting the form from the first question.',
      maxlength: 500,
    },
    fallbackInvalidMessage: {
      type: String,
      default: 'Please provide a valid response to continue.',
      maxlength: 500,
    },
    sessionTimeoutMinutes: {
      type: Number,
      default: 60,
      min: 5,
      max: 1440,
    },
    allowMultipleSubmissions: {
      type: Boolean,
      default: true,
    },
    notifyChatId: {
      type: String,
      default: '',
      trim: true,
      maxlength: 64,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

module.exports =
  mongoose.models.FormBotConfiguration ||
  mongoose.model('FormBotConfiguration', formBotConfigurationSchema);
