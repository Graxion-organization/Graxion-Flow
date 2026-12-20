const FIELD_TYPES = [
  {
    type: 'short_text',
    label: 'Short Text',
    description: 'Single-line text response',
    hasOptions: false,
    supportsLength: true,
    supportsNumeric: false,
    supportsPattern: true,
  },
  {
    type: 'long_text',
    label: 'Long Text',
    description: 'Multi-line paragraph response',
    hasOptions: false,
    supportsLength: true,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'number',
    label: 'Number',
    description: 'Numeric value with optional min/max range',
    hasOptions: false,
    supportsLength: false,
    supportsNumeric: true,
    supportsPattern: false,
  },
  {
    type: 'email',
    label: 'Email',
    description: 'Valid email address',
    hasOptions: false,
    supportsLength: true,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'phone',
    label: 'Phone',
    description: 'Phone number with country code',
    hasOptions: false,
    supportsLength: true,
    supportsNumeric: false,
    supportsPattern: true,
  },
  {
    type: 'dropdown',
    label: 'Dropdown',
    description: 'Select one option from an inline menu',
    hasOptions: true,
    supportsLength: false,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'single_choice',
    label: 'Single Choice',
    description: 'Pick one option via inline buttons',
    hasOptions: true,
    supportsLength: false,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'multiple_choice',
    label: 'Multiple Choice',
    description: 'Toggle multiple options and confirm',
    hasOptions: true,
    supportsLength: false,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'yes_no',
    label: 'Yes / No',
    description: 'Simple binary confirmation button choice',
    hasOptions: false,
    supportsLength: false,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'date',
    label: 'Date',
    description: 'Calendar date (YYYY-MM-DD or DD/MM/YYYY)',
    hasOptions: false,
    supportsLength: false,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'url',
    label: 'URL',
    description: 'Website link (http:// or https://)',
    hasOptions: false,
    supportsLength: true,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'telegram_username',
    label: 'Telegram Username',
    description: '@username handle with quick-fill option',
    hasOptions: false,
    supportsLength: false,
    supportsNumeric: false,
    supportsPattern: false,
  },
  {
    type: 'account_id',
    label: 'Account ID',
    description: 'User or Telegram account identifier',
    hasOptions: false,
    supportsLength: true,
    supportsNumeric: false,
    supportsPattern: true,
  },
];

const FIELD_TYPE_KEYS = FIELD_TYPES.map((f) => f.type);

const OPTION_FIELD_TYPES = new Set(['dropdown', 'single_choice', 'multiple_choice']);

const FORM_STATUSES = ['draft', 'published', 'archived'];
const SUBMISSION_STATUSES = ['new', 'reviewed', 'archived'];

const CALLBACK_PREFIX = 'fb:';

const LIMITS = {
  MAX_FIELDS_PER_FORM: 40,
  MAX_OPTIONS_PER_FIELD: 25,
  MAX_OPTION_LABEL_LEN: 60,
  MAX_TEXT_ANSWER_LEN: 2000,
  MAX_BUTTON_TEXT_LEN: 48,
  MAX_REGEX_LEN: 120,
  DEFAULT_SESSION_TIMEOUT_MINUTES: 60,
};

module.exports = {
  FIELD_TYPES,
  FIELD_TYPE_KEYS,
  OPTION_FIELD_TYPES,
  FORM_STATUSES,
  SUBMISSION_STATUSES,
  CALLBACK_PREFIX,
  LIMITS,
};
