/**
 * Formula-injection safe RFC 4180 CSV serializer for Form Bot submissions.
 */
function neutralizeFormula(value) {
  const str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(value) {
  const safe = neutralizeFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildSubmissionsCsv({ submissions = [], form = null }) {
  const dynamicColumns = [];
  const seenKeys = new Set();

  if (form && Array.isArray(form.fields)) {
    const ordered = [...form.fields].sort((a, b) => (a.order || 0) - (b.order || 0));
    for (const field of ordered) {
      if (field?.key && !seenKeys.has(field.key)) {
        seenKeys.add(field.key);
        dynamicColumns.push({ key: field.key, label: field.label || field.key });
      }
    }
  }

  for (const sub of submissions) {
    for (const ans of sub.answers || []) {
      if (ans?.key && !seenKeys.has(ans.key)) {
        seenKeys.add(ans.key);
        dynamicColumns.push({ key: ans.key, label: ans.label || ans.key });
      }
    }
  }

  const headers = [
    'Submission ID',
    'Form Title',
    'Status',
    'Submitted At',
    'Telegram User ID',
    'Telegram Username',
    'Telegram Name',
    ...dynamicColumns.map((c) => c.label),
  ];

  const rows = [headers.map(escapeCsvCell).join(',')];

  for (const sub of submissions) {
    const answerLookup = new Map();
    for (const ans of sub.answers || []) {
      answerLookup.set(ans.key, ans.displayValue ?? ans.value ?? '');
    }

    const row = [
      String(sub._id || ''),
      sub.formTitle || '',
      sub.status || 'new',
      sub.submittedAt ? new Date(sub.submittedAt).toISOString() : '',
      sub.telegramUserId || '',
      sub.telegramUsername ? `@${String(sub.telegramUsername).replace(/^@/, '')}` : '',
      sub.telegramFirstName || '',
      ...dynamicColumns.map((col) => {
        const val = answerLookup.has(col.key) ? answerLookup.get(col.key) : '';
        return Array.isArray(val) ? val.join('; ') : val;
      }),
    ];

    rows.push(row.map(escapeCsvCell).join(','));
  }

  // Add UTF-8 BOM so Excel opens international text cleanly
  return `\uFEFF${rows.join('\r\n')}`;
}

module.exports = {
  neutralizeFormula,
  escapeCsvCell,
  buildSubmissionsCsv,
};
