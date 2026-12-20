const {
  FIELD_TYPE_KEYS,
  OPTION_FIELD_TYPES,
  LIMITS,
} = require('../utils/formBotConstants');

const sanitizeSlug = (raw, fallback = 'form') => {
  const cleaned = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return cleaned || fallback;
};

const sanitizeKey = (raw, fallback = 'field') => {
  const cleaned = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 56);
  return cleaned || fallback;
};

const normalizeCommand = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const stripped = raw.trim().toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9_]/g, '');
  if (!stripped) return '';
  return `/${stripped.slice(0, 32)}`;
};

const parseNullableNumber = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
};

const isSafeRegexPattern = (pattern) => {
  if (!pattern || typeof pattern !== 'string') return true;
  if (pattern.length > LIMITS.MAX_REGEX_LEN) return false;
  // Reject obvious catastrophic backtracking constructs
  if (/(\+|\*|\{[0-9,]+\})\s*\)(\+|\*|\{[0-9,]+\})/.test(pattern)) return false;
  try {
    // eslint-disable-next-line no-new
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
};

function validateAndNormalizeFields(rawFields) {
  if (!Array.isArray(rawFields)) {
    return { valid: false, error: 'Fields must be an array.', fields: [] };
  }
  if (rawFields.length > LIMITS.MAX_FIELDS_PER_FORM) {
    return {
      valid: false,
      error: `A form can contain at most ${LIMITS.MAX_FIELDS_PER_FORM} fields.`,
      fields: [],
    };
  }

  const normalized = [];
  const usedIds = new Set();
  const usedKeys = new Set();

  for (let i = 0; i < rawFields.length; i += 1) {
    const f = rawFields[i] || {};
    const type = String(f.type || '').trim();
    if (!FIELD_TYPE_KEYS.includes(type)) {
      return { valid: false, error: `Unsupported field type "${type}" at position ${i + 1}.`, fields: [] };
    }

    const label = String(f.label || '').trim().slice(0, 160);
    if (!label) {
      return { valid: false, error: `Field #${i + 1} requires a label.`, fields: [] };
    }

    let id = String(f.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || usedIds.has(id)) {
      id = `fld_${i + 1}_${Date.now().toString(36).slice(-4)}`;
    }
    usedIds.add(id);

    const baseKey = sanitizeKey(f.key || label, `field_${i + 1}`);
    let key = baseKey;
    let suffix = 2;
    while (usedKeys.has(key)) {
      key = `${baseKey.slice(0, 50)}_${suffix}`;
      suffix += 1;
    }
    usedKeys.add(key);

    let options = [];
    if (OPTION_FIELD_TYPES.has(type)) {
      if (!Array.isArray(f.options) || f.options.length === 0) {
        return {
          valid: false,
          error: `Field "${label}" requires at least one option.`,
          fields: [],
        };
      }
      if (f.options.length > LIMITS.MAX_OPTIONS_PER_FIELD) {
        return {
          valid: false,
          error: `Field "${label}" can have at most ${LIMITS.MAX_OPTIONS_PER_FIELD} options.`,
          fields: [],
        };
      }
      const seenOptIds = new Set();
      options = f.options.map((opt, idx) => {
        const optLabel =
          typeof opt === 'string'
            ? opt.trim().slice(0, LIMITS.MAX_OPTION_LABEL_LEN)
            : String(opt?.label || opt?.value || '').trim().slice(0, LIMITS.MAX_OPTION_LABEL_LEN);
        const optValue =
          typeof opt === 'string'
            ? optLabel
            : String(opt?.value || optLabel).trim().slice(0, 80);
        let optId =
          typeof opt === 'object' && opt?.id
            ? String(opt.id).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
            : `o${idx + 1}`;
        if (!optId || seenOptIds.has(optId)) optId = `o${idx + 1}_${i}`;
        seenOptIds.add(optId);
        return { id: optId, label: optLabel || `Option ${idx + 1}`, value: optValue || optLabel || `option_${idx + 1}` };
      }).filter((o) => o.label);

      if (options.length === 0) {
        return { valid: false, error: `Field "${label}" requires at least one valid option.`, fields: [] };
      }
    } else if (type === 'yes_no') {
      options = [
        { id: 'yes', label: 'Yes', value: 'Yes' },
        { id: 'no', label: 'No', value: 'No' },
      ];
    }

    const v = f.validation && typeof f.validation === 'object' ? f.validation : {};
    const pattern = String(v.pattern || '').trim().slice(0, LIMITS.MAX_REGEX_LEN);
    if (pattern && !isSafeRegexPattern(pattern)) {
      return {
        valid: false,
        error: `Field "${label}" has an invalid or unsafe validation pattern.`,
        fields: [],
      };
    }

    normalized.push({
      id,
      key,
      type,
      label,
      placeholder: String(f.placeholder || '').trim().slice(0, 160),
      description: String(f.description || '').trim().slice(0, 400),
      required: f.required !== false,
      options,
      validation: {
        minLength: parseNullableNumber(v.minLength),
        maxLength: parseNullableNumber(v.maxLength),
        min: parseNullableNumber(v.min),
        max: parseNullableNumber(v.max),
        pattern,
        customMessage: String(v.customMessage || '').trim().slice(0, 240),
      },
      order: i,
    });
  }

  return { valid: true, error: null, fields: normalized };
}

function isValidHttpUrl(input) {
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidDateString(input) {
  const s = String(input || '').trim();
  // Accept YYYY-MM-DD
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year; let month; let day;
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    // Accept DD/MM/YYYY or DD-MM-YYYY
    match = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!match) return { valid: false, normalized: '' };
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) {
    return { valid: false, normalized: '' };
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return { valid: false, normalized: '' };
  }
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { valid: true, normalized: iso };
}

/**
 * Deterministic response validator for all 13 Form Bot field types.
 * Zero AI calls.
 */
function validateFieldResponse(field, rawInput) {
  const v = field.validation || {};
  const customMsg = v.customMessage && String(v.customMessage).trim();

  if (field.type === 'multiple_choice') {
    const arr = Array.isArray(rawInput) ? rawInput.filter(Boolean).map(String) : [];
    if (arr.length === 0) {
      if (field.required) {
        return {
          valid: false,
          error: customMsg || 'Please select at least one option before continuing.',
        };
      }
      return { valid: true, value: [], displayValue: '—' };
    }
    const allowedValues = new Set((field.options || []).map((o) => o.value));
    const validSelections = arr.filter((val) => allowedValues.has(val));
    if (validSelections.length === 0) {
      return { valid: false, error: customMsg || 'Please choose from the available options.' };
    }
    const labels = validSelections.map((val) => {
      const opt = (field.options || []).find((o) => o.value === val);
      return opt ? opt.label : val;
    });
    return { valid: true, value: validSelections, displayValue: labels.join(', ') };
  }

  const text = String(rawInput ?? '').trim();

  if (!text) {
    if (field.required) {
      return { valid: false, error: customMsg || 'This question is required. Please enter a response.' };
    }
    return { valid: true, value: '', displayValue: '—' };
  }

  if (text.length > LIMITS.MAX_TEXT_ANSWER_LEN) {
    return {
      valid: false,
      error: `Response is too long (maximum ${LIMITS.MAX_TEXT_ANSWER_LEN} characters).`,
    };
  }

  switch (field.type) {
    case 'short_text':
    case 'long_text': {
      if (v.minLength !== null && v.minLength !== undefined && text.length < v.minLength) {
        return { valid: false, error: customMsg || `Please enter at least ${v.minLength} characters.` };
      }
      if (v.maxLength !== null && v.maxLength !== undefined && text.length > v.maxLength) {
        return { valid: false, error: customMsg || `Please keep your answer under ${v.maxLength} characters.` };
      }
      if (v.pattern && isSafeRegexPattern(v.pattern)) {
        const re = new RegExp(v.pattern);
        if (!re.test(text)) {
          return { valid: false, error: customMsg || 'Your answer does not match the required format.' };
        }
      }
      return { valid: true, value: text, displayValue: text };
    }

    case 'number': {
      const normalizedNumStr = text.replace(/,/g, '');
      if (!/^-?\d+(\.\d+)?$/.test(normalizedNumStr)) {
        return { valid: false, error: customMsg || 'Please enter a valid number (for example: 42 or 3.5).' };
      }
      const num = Number(normalizedNumStr);
      if (!Number.isFinite(num)) {
        return { valid: false, error: customMsg || 'Please enter a valid finite number.' };
      }
      if (v.min !== null && v.min !== undefined && num < v.min) {
        return { valid: false, error: customMsg || `Number must be at least ${v.min}.` };
      }
      if (v.max !== null && v.max !== undefined && num > v.max) {
        return { valid: false, error: customMsg || `Number must be at most ${v.max}.` };
      }
      return { valid: true, value: num, displayValue: String(num) };
    }

    case 'email': {
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
      if (!emailRe.test(text)) {
        return { valid: false, error: customMsg || 'Please enter a valid email address (e.g. name@example.com).' };
      }
      return { valid: true, value: text.toLowerCase(), displayValue: text.toLowerCase() };
    }

    case 'phone': {
      const digits = text.replace(/[^\d]/g, '');
      if (digits.length < 7 || digits.length > 15 || !/^[+]?[\d\s\-().]{7,24}$/.test(text)) {
        return { valid: false, error: customMsg || 'Please enter a valid phone number (7–15 digits).' };
      }
      if (v.pattern && isSafeRegexPattern(v.pattern) && !new RegExp(v.pattern).test(text)) {
        return { valid: false, error: customMsg || 'Phone number format does not match the required pattern.' };
      }
      return { valid: true, value: text, displayValue: text };
    }

    case 'dropdown':
    case 'single_choice': {
      const matched = (field.options || []).find(
        (o) =>
          o.value === text ||
          o.id === text ||
          o.label.toLowerCase() === text.toLowerCase()
      );
      if (!matched) {
        return { valid: false, error: customMsg || 'Please choose one of the provided options.' };
      }
      return { valid: true, value: matched.value, displayValue: matched.label };
    }

    case 'yes_no': {
      const lower = text.toLowerCase();
      if (['yes', 'y', 'true', '1'].includes(lower)) {
        return { valid: true, value: 'Yes', displayValue: 'Yes' };
      }
      if (['no', 'n', 'false', '0'].includes(lower)) {
        return { valid: true, value: 'No', displayValue: 'No' };
      }
      return { valid: false, error: customMsg || 'Please select Yes or No.' };
    }

    case 'date': {
      const parsed = isValidDateString(text);
      if (!parsed.valid) {
        return { valid: false, error: customMsg || 'Please enter a valid date (YYYY-MM-DD or DD/MM/YYYY).' };
      }
      return { valid: true, value: parsed.normalized, displayValue: parsed.normalized };
    }

    case 'url': {
      const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      if (!isValidHttpUrl(candidate) || !candidate.includes('.')) {
        return { valid: false, error: customMsg || 'Please enter a valid website URL (e.g. https://example.com).' };
      }
      return { valid: true, value: candidate, displayValue: candidate };
    }

    case 'telegram_username': {
      const handle = text.replace(/^@+/, '');
      if (!/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(handle)) {
        return {
          valid: false,
          error: customMsg || 'Please enter a valid Telegram username (5–32 chars, starting with a letter, e.g. @alex_dev).',
        };
      }
      return { valid: true, value: `@${handle}`, displayValue: `@${handle}` };
    }

    case 'account_id': {
      if (v.minLength !== null && v.minLength !== undefined && text.length < v.minLength) {
        return { valid: false, error: customMsg || `Account ID must be at least ${v.minLength} characters.` };
      }
      if (v.maxLength !== null && v.maxLength !== undefined && text.length > v.maxLength) {
        return { valid: false, error: customMsg || `Account ID must be at most ${v.maxLength} characters.` };
      }
      if (v.pattern && isSafeRegexPattern(v.pattern) && !new RegExp(v.pattern).test(text)) {
        return { valid: false, error: customMsg || 'Account ID does not match the required format.' };
      }
      if (!/^[a-zA-Z0-9_.:-]{2,64}$/.test(text)) {
        return { valid: false, error: customMsg || 'Please enter a valid Account ID (letters, numbers, _, -, .).' };
      }
      return { valid: true, value: text, displayValue: text };
    }

    default:
      return { valid: true, value: text, displayValue: text };
  }
}

module.exports = {
  sanitizeSlug,
  sanitizeKey,
  normalizeCommand,
  isSafeRegexPattern,
  isValidHttpUrl,
  validateAndNormalizeFields,
  validateFieldResponse,
};
