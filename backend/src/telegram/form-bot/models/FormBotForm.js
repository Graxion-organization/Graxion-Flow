const mongoose = require('mongoose');
const { FIELD_TYPE_KEYS, FORM_STATUSES } = require('../utils/formBotConstants');

const formFieldValidationSchema = new mongoose.Schema(
  {
    minLength: { type: Number, default: null },
    maxLength: { type: Number, default: null },
    min: { type: Number, default: null },
    max: { type: Number, default: null },
    pattern: { type: String, default: '', maxlength: 120 },
    customMessage: { type: String, default: '', maxlength: 240 },
  },
  { _id: false }
);

const formFieldOptionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 40 },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    value: { type: String, required: true, trim: true, maxlength: 80 },
  },
  { _id: false }
);

const formFieldSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, maxlength: 48 },
    key: { type: String, required: true, trim: true, maxlength: 64 },
    type: { type: String, enum: FIELD_TYPE_KEYS, required: true },
    label: { type: String, required: true, trim: true, maxlength: 160 },
    placeholder: { type: String, default: '', trim: true, maxlength: 160 },
    description: { type: String, default: '', trim: true, maxlength: 400 },
    required: { type: Boolean, default: true },
    options: { type: [formFieldOptionSchema], default: [] },
    validation: { type: formFieldValidationSchema, default: () => ({}) },
    order: { type: Number, default: 0 },
  },
  { _id: false }
);

const formBotFormSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    telegramAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TelegramAccount',
      default: null,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 80,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 600,
    },
    triggerCommand: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    welcomeMessage: {
      type: String,
      default: 'Please answer a few quick questions to complete this form.',
      maxlength: 1000,
    },
    confirmationMessage: {
      type: String,
      default: 'Thank you! Your submission has been received.',
      maxlength: 1000,
    },
    showSummaryBeforeSubmit: {
      type: Boolean,
      default: true,
    },
    allowMultipleSubmissions: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: FORM_STATUSES,
      default: 'draft',
      index: true,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    fields: {
      type: [formFieldSchema],
      default: [],
    },
    submissionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true }
);

formBotFormSchema.index({ organization: 1, slug: 1 }, { unique: true });
formBotFormSchema.index({ organization: 1, status: 1, triggerCommand: 1 });

module.exports =
  mongoose.models.FormBotForm || mongoose.model('FormBotForm', formBotFormSchema);
