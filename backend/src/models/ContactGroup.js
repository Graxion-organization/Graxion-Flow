const mongoose = require('mongoose');

const contactGroupSchema = new mongoose.Schema({
  organization: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organization',
    required: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  description: {
    type: String,
    trim: true,
    maxlength: 250,
    default: '',
  },
  contacts: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Contact',
  }],
  manualPhones: [{
    type: String,
    trim: true,
  }],
  filterCriteria: {
    type: mongoose.Schema.Types.Mixed,
  },
  contactCount: {
    type: Number,
    default: 0,
  },
}, { timestamps: true });

contactGroupSchema.index({ organization: 1, name: 1 });

module.exports = mongoose.model('ContactGroup', contactGroupSchema);