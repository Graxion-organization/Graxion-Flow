export const FORM_FIELD_TYPES = [
  { type: 'short_text', label: 'Short Text', desc: 'Single-line answer', hasOptions: false, supportsLength: true, supportsNumeric: false, supportsPattern: true, defaultPlaceholder: 'Type your answer...' },
  { type: 'long_text', label: 'Long Text', desc: 'Multi-line paragraph', hasOptions: false, supportsLength: true, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: 'Write details here...' },
  { type: 'number', label: 'Number', desc: 'Numeric value & range', hasOptions: false, supportsLength: false, supportsNumeric: true, supportsPattern: false, defaultPlaceholder: 'e.g. 25' },
  { type: 'email', label: 'Email', desc: 'Validated email address', hasOptions: false, supportsLength: true, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: 'name@example.com' },
  { type: 'phone', label: 'Phone', desc: 'Phone number', hasOptions: false, supportsLength: true, supportsNumeric: false, supportsPattern: true, defaultPlaceholder: '+91 98765 43210' },
  { type: 'dropdown', label: 'Dropdown', desc: 'Single select inline menu', hasOptions: true, supportsLength: false, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: '' },
  { type: 'single_choice', label: 'Single Choice', desc: 'Pick one inline button', hasOptions: true, supportsLength: false, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: '' },
  { type: 'multiple_choice', label: 'Multiple Choice', desc: 'Toggle multiple options', hasOptions: true, supportsLength: false, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: '' },
  { type: 'yes_no', label: 'Yes / No', desc: 'Binary choice buttons', hasOptions: false, supportsLength: false, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: '' },
  { type: 'date', label: 'Date', desc: 'YYYY-MM-DD or DD/MM/YYYY', hasOptions: false, supportsLength: false, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: 'YYYY-MM-DD' },
  { type: 'url', label: 'URL', desc: 'Website link (http/https)', hasOptions: false, supportsLength: true, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: 'https://example.com' },
  { type: 'telegram_username', label: 'Telegram Username', desc: '@username with quick fill', hasOptions: false, supportsLength: false, supportsNumeric: false, supportsPattern: false, defaultPlaceholder: '@username' },
  { type: 'account_id', label: 'Account ID', desc: 'User or Telegram ID', hasOptions: false, supportsLength: true, supportsNumeric: false, supportsPattern: true, defaultPlaceholder: 'e.g. ACC-1042' },
];

export const getFieldTypeMeta = (type) =>
  FORM_FIELD_TYPES.find((t) => t.type === type) || FORM_FIELD_TYPES[0];

export const createEmptyField = (type = 'short_text', order = 0) => {
  const meta = getFieldTypeMeta(type);
  const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const field = {
    id: `fld_${uid}`,
    key: `${type}_${order + 1}`,
    type,
    label: `${meta.label} Question`,
    placeholder: meta.defaultPlaceholder || '',
    description: '',
    required: true,
    options: meta.hasOptions
      ? [
          { id: `o1_${uid}`, label: 'Option 1', value: 'Option 1' },
          { id: `o2_${uid}`, label: 'Option 2', value: 'Option 2' },
        ]
      : type === 'yes_no'
        ? [
            { id: 'yes', label: 'Yes', value: 'Yes' },
            { id: 'no', label: 'No', value: 'No' },
          ]
        : [],
    validation: {
      minLength: null,
      maxLength: null,
      min: null,
      max: null,
      pattern: '',
      customMessage: '',
    },
    order,
  };
  return field;
};

/**
 * Deterministic client-side validator mirroring backend rules for live Form Preview.
 * Zero AI calls.
 */
export const validatePreviewResponse = (field, rawInput) => {
  const v = field?.validation || {};
  const customMsg = v.customMessage && String(v.customMessage).trim();

  if (field.type === 'multiple_choice') {
    const arr = Array.isArray(rawInput) ? rawInput.filter(Boolean) : [];
    if (arr.length === 0) {
      if (field.required) return { valid: false, error: customMsg || 'Please select at least one option.' };
      return { valid: true, value: [], displayValue: '—' };
    }
    const labels = arr.map((val) => {
      const opt = (field.options || []).find((o) => o.value === val);
      return opt ? opt.label : val;
    });
    return { valid: true, value: arr, displayValue: labels.join(', ') };
  }

  const text = String(rawInput ?? '').trim();
  if (!text) {
    if (field.required) return { valid: false, error: customMsg || 'This question is required.' };
    return { valid: true, value: '', displayValue: '—' };
  }

  switch (field.type) {
    case 'short_text':
    case 'long_text':
      if (v.minLength !== null && v.minLength !== '' && text.length < Number(v.minLength)) {
        return { valid: false, error: customMsg || `Minimum ${v.minLength} characters required.` };
      }
      if (v.maxLength !== null && v.maxLength !== '' && text.length > Number(v.maxLength)) {
        return { valid: false, error: customMsg || `Maximum ${v.maxLength} characters allowed.` };
      }
      if (v.pattern) {
        try {
          if (!new RegExp(v.pattern).test(text)) {
            return { valid: false, error: customMsg || 'Answer does not match the required format.' };
          }
        } catch {
          // ignore invalid draft regex
        }
      }
      return { valid: true, value: text, displayValue: text };

    case 'number': {
      const clean = text.replace(/,/g, '');
      if (!/^-?\d+(\.\d+)?$/.test(clean)) {
        return { valid: false, error: customMsg || 'Please enter a valid number.' };
      }
      const num = Number(clean);
      if (v.min !== null && v.min !== '' && num < Number(v.min)) {
        return { valid: false, error: customMsg || `Must be at least ${v.min}.` };
      }
      if (v.max !== null && v.max !== '' && num > Number(v.max)) {
        return { valid: false, error: customMsg || `Must be at most ${v.max}.` };
      }
      return { valid: true, value: num, displayValue: String(num) };
    }

    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)) {
        return { valid: false, error: customMsg || 'Please enter a valid email address.' };
      }
      return { valid: true, value: text.toLowerCase(), displayValue: text.toLowerCase() };

    case 'phone': {
      const digits = text.replace(/[^\d]/g, '');
      if (digits.length < 7 || digits.length > 15 || !/^[+]?[\d\s\-().]{7,24}$/.test(text)) {
        return { valid: false, error: customMsg || 'Please enter a valid phone number (7–15 digits).' };
      }
      return { valid: true, value: text, displayValue: text };
    }

    case 'date': {
      let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      let y; let m; let d;
      if (match) {
        y = Number(match[1]); m = Number(match[2]); d = Number(match[3]);
      } else {
        match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
        if (!match) return { valid: false, error: customMsg || 'Use YYYY-MM-DD or DD/MM/YYYY format.' };
        d = Number(match[1]); m = Number(match[2]); y = Number(match[3]);
      }
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
        return { valid: false, error: customMsg || 'Please enter a valid calendar date.' };
      }
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      return { valid: true, value: iso, displayValue: iso };
    }

    case 'url': {
      const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      try {
        const parsed = new URL(candidate);
        if (!['http:', 'https:'].includes(parsed.protocol) || !candidate.includes('.')) throw new Error('bad');
        return { valid: true, value: candidate, displayValue: candidate };
      } catch {
        return { valid: false, error: customMsg || 'Please enter a valid URL (e.g. https://example.com).' };
      }
    }

    case 'telegram_username': {
      const handle = text.replace(/^@+/, '');
      if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(handle)) {
        return { valid: false, error: customMsg || 'Valid Telegram username required (e.g. @alex_dev).' };
      }
      return { valid: true, value: `@${handle}`, displayValue: `@${handle}` };
    }

    case 'account_id':
      if (!/^[a-zA-Z0-9_.:-]{2,64}$/.test(text)) {
        return { valid: false, error: customMsg || 'Use letters, numbers, _, -, or .' };
      }
      return { valid: true, value: text, displayValue: text };

    case 'yes_no': {
      const lower = text.toLowerCase();
      if (['yes', 'y', 'true', '1'].includes(lower)) return { valid: true, value: 'Yes', displayValue: 'Yes' };
      if (['no', 'n', 'false', '0'].includes(lower)) return { valid: true, value: 'No', displayValue: 'No' };
      return { valid: false, error: customMsg || 'Choose Yes or No.' };
    }

    case 'dropdown':
    case 'single_choice': {
      const found = (field.options || []).find((o) => o.value === text || o.label.toLowerCase() === text.toLowerCase());
      if (!found) return { valid: false, error: customMsg || 'Select one of the listed options.' };
      return { valid: true, value: found.value, displayValue: found.label };
    }

    default:
      return { valid: true, value: text, displayValue: text };
  }
};
