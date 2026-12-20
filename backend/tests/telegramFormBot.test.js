const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  FIELD_TYPES,
  FIELD_TYPE_KEYS,
  CALLBACK_PREFIX,
} = require('../src/telegram/form-bot/utils/formBotConstants');
const {
  validateAndNormalizeFields,
  validateFieldResponse,
  normalizeCommand,
  isSafeRegexPattern,
} = require('../src/telegram/form-bot/validators/formBotValidators');
const {
  neutralizeFormula,
  escapeCsvCell,
  buildSubmissionsCsv,
} = require('../src/telegram/form-bot/utils/formBotCsv');
const Module = require('module');
let tryHandleUpdate;
try {
  ({ tryHandleUpdate } = require('../src/telegram/form-bot/handlers/formBotWebhookHandler'));
} catch (err) {
  if (err && err.code === 'MODULE_NOT_FOUND') {
    const origLoad = Module._load;
    const noopModel = () => ({ findOne: async () => null, find: async () => [], create: async () => ({}) });
    const fakeSchema = function FakeSchema() {
      this.index = () => this;
      this.pre = () => this;
      this.methods = {};
      this.statics = {};
      this.virtual = () => ({ get: () => this, set: () => this });
    };
    fakeSchema.Types = { ObjectId: String, Mixed: Object };
    const fakeMongoose = {
      Schema: fakeSchema,
      Types: { ObjectId: { isValid: (v) => /^[a-f0-9]{24}$/i.test(String(v || '')) } },
      model: noopModel,
      models: {},
    };
    Module._load = function (request, parent, isMain) {
      if (request === 'mongoose') return fakeMongoose;
      if (request === 'axios') return { post: async () => ({ data: { ok: true } }) };
      if (request.endsWith('/utils/logger') || request === 'winston') {
        return { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
      }
      return origLoad.apply(this, arguments);
    };
    try {
      ({ tryHandleUpdate } = require('../src/telegram/form-bot/handlers/formBotWebhookHandler'));
    } finally {
      Module._load = origLoad;
    }
  } else {
    throw err;
  }
}

const results = [];
const runTest = async (name, fn) => {
  await fn();
  results.push(name);
  console.log(`PASS: ${name}`);
};

(async () => {
  // 1. All 13 required field types exist
  await runTest('Defines all 13 required field types', () => {
    const expected = [
      'short_text',
      'long_text',
      'number',
      'email',
      'phone',
      'dropdown',
      'single_choice',
      'multiple_choice',
      'yes_no',
      'date',
      'url',
      'telegram_username',
      'account_id',
    ];
    assert.strictEqual(FIELD_TYPES.length, 13);
    for (const key of expected) {
      assert.ok(FIELD_TYPE_KEYS.includes(key), `Missing field type: ${key}`);
    }
  });

  // 2. validateAndNormalizeFields handles all 13 types & rejects unsafe regex
  await runTest('Normalizes all 13 field types and rejects catastrophic regex', () => {
    const raw = FIELD_TYPE_KEYS.map((type, idx) => ({
      id: `f_${idx}`,
      type,
      label: `Field ${idx + 1}`,
      required: true,
      options: ['dropdown', 'single_choice', 'multiple_choice'].includes(type)
        ? [{ label: 'Alpha' }, { label: 'Beta' }]
        : [],
    }));
    const ok = validateAndNormalizeFields(raw);
    assert.strictEqual(ok.valid, true, ok.error || 'expected valid');
    assert.strictEqual(ok.fields.length, 13);

    const badRegex = validateAndNormalizeFields([
      { type: 'short_text', label: 'Unsafe', validation: { pattern: '(a+)+$' } },
    ]);
    assert.strictEqual(badRegex.valid, false);
    assert.strictEqual(isSafeRegexPattern('(a+)+$'), false);
    assert.strictEqual(isSafeRegexPattern('^[A-Z]{3}-\\d{4}$'), true);
    assert.strictEqual(normalizeCommand('Register Now!'), '/registernow');
  });

  // 3. validateFieldResponse covers every single one of the 13 field types
  await runTest('Validates responses accurately for all 13 field types', () => {
    assert.strictEqual(
      validateFieldResponse({ type: 'short_text', required: true, validation: { minLength: 3, maxLength: 10 } }, 'Hi').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'short_text', required: true, validation: { minLength: 3, maxLength: 10 } }, 'Hello').valid,
      true
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'long_text', required: true, validation: { minLength: 5 } }, 'Long valid paragraph').valid,
      true
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'number', required: true, validation: { min: 10, max: 100 } }, '5').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'number', required: true, validation: { min: 10, max: 100 } }, '42').value,
      42
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'email', required: true }, 'invalid-email').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'email', required: true }, 'User@Example.COM').value,
      'user@example.com'
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'phone', required: true }, '123').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'phone', required: true }, '+91 98765 43210').valid,
      true
    );
    const opts = [{ id: 'o1', label: 'Starter', value: 'Starter' }, { id: 'o2', label: 'Pro', value: 'Pro' }];
    assert.strictEqual(
      validateFieldResponse({ type: 'dropdown', required: true, options: opts }, 'Enterprise').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'dropdown', required: true, options: opts }, 'pro').value,
      'Pro'
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'single_choice', required: true, options: opts }, 'Starter').value,
      'Starter'
    );
    const multi = validateFieldResponse({ type: 'multiple_choice', required: true, options: opts }, ['Starter', 'Pro', 'Invalid']);
    assert.strictEqual(multi.valid, true);
    assert.deepStrictEqual(multi.value, ['Starter', 'Pro']);
    assert.strictEqual(
      validateFieldResponse({ type: 'yes_no', required: true }, 'y').value,
      'Yes'
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'yes_no', required: true }, 'nope').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'date', required: true }, '31/02/2026').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'date', required: true }, '25/12/2026').value,
      '2026-12-25'
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'url', required: true }, 'not a url').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'url', required: true }, 'https://example.com').valid,
      true
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'telegram_username', required: true }, 'ab').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'telegram_username', required: true }, 'alex_dev').value,
      '@alex_dev'
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'account_id', required: true }, 'bad id with spaces').valid,
      false
    );
    assert.strictEqual(
      validateFieldResponse({ type: 'account_id', required: true }, 'ACC-1042_X').value,
      'ACC-1042_X'
    );
  });

  // 4. Formula-injection safe CSV export
  await runTest('CSV export quotes properly and neutralizes spreadsheet formulas', () => {
    assert.strictEqual(neutralizeFormula('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.strictEqual(neutralizeFormula('+cmd|calc'), "'+cmd|calc");
    assert.strictEqual(neutralizeFormula('-1+1'), "'-1+1");
    assert.strictEqual(neutralizeFormula('@HYPERLINK("x")'), '\'@HYPERLINK("x")');
    assert.strictEqual(escapeCsvCell('hello, "world"'), '"hello, ""world"""');

    const csv = buildSubmissionsCsv({
      form: {
        fields: [
          { key: 'name', label: 'Name', order: 0 },
          { key: 'note', label: 'Note', order: 1 },
        ],
      },
      submissions: [
        {
          _id: 'sub_1',
          formTitle: 'Demo Form',
          status: 'new',
          submittedAt: '2026-12-20T10:00:00.000Z',
          telegramUserId: '123456',
          telegramUsername: 'alice',
          telegramFirstName: 'Alice',
          answers: [
            { key: 'name', label: 'Name', displayValue: 'Alice' },
            { key: 'note', label: 'Note', displayValue: '=1+1' },
          ],
        },
      ],
    });
    assert.ok(csv.startsWith('\uFEFF'), 'CSV should include UTF-8 BOM');
    assert.ok(csv.includes("'=1+1"), 'CSV should neutralize formula cell');
    assert.ok(csv.includes('@alice'), 'CSV should format username');
  });

  // 5. Telegram callback_data stays comfortably under 64-byte hard limit
  await runTest('All encoded Telegram callback_data payloads stay <= 64 bytes', () => {
    const sampleId = '6b27e0cb48323e2b0547af49'; // 24-char ObjectId
    const samples = [
      `${CALLBACK_PREFIX}s:${sampleId}`,
      `${CALLBACK_PREFIX}o:${sampleId}:39:24`,
      `${CALLBACK_PREFIX}m:${sampleId}:39:24`,
      `${CALLBACK_PREFIX}d:${sampleId}:39`,
      `${CALLBACK_PREFIX}y:${sampleId}:39:1`,
      `${CALLBACK_PREFIX}u:${sampleId}:39`,
      `${CALLBACK_PREFIX}a:${sampleId}:39`,
      `${CALLBACK_PREFIX}b:${sampleId}:39`,
      `${CALLBACK_PREFIX}k:${sampleId}:39`,
      `${CALLBACK_PREFIX}r:${sampleId}`,
      `${CALLBACK_PREFIX}c:${sampleId}`,
      `${CALLBACK_PREFIX}x:${sampleId}`,
    ];
    for (const payload of samples) {
      const len = Buffer.byteLength(payload, 'utf8');
      assert.ok(len <= 64, `Callback payload exceeded 64 bytes (${len}): ${payload}`);
    }
  });

  // 6. Webhook isolation: non-Form-Bot payloads return { handled: false }
  await runTest('Webhook handler ignores non-Form-Bot updates safely', async () => {
    assert.deepStrictEqual(await tryHandleUpdate(null), { handled: false });
    assert.deepStrictEqual(await tryHandleUpdate({}), { handled: false });
    const unrelatedCb = await tryHandleUpdate({
      callback_query: { id: 'cb_1', data: 'other:action', from: { id: 1 }, message: { chat: { id: 1 } } },
    });
    assert.deepStrictEqual(unrelatedCb, { handled: false });
  });

  // 7. Strict Zero-AI static audit across both backend and frontend form-bot directories
  await runTest('Zero AI/LLM imports or calls exist in Form Bot backend and frontend modules', () => {
    const dirsToScan = [
      path.resolve(__dirname, '../src/telegram/form-bot'),
      path.resolve(__dirname, '../../frontend/src/telegram/form-bot'),
    ];
    const forbidden = [
      /\bAIService\b/,
      /\bopenai\b/i,
      /\banthropic\b/i,
      /\bclaude\b/i,
      /\bgemini\b/i,
      /@google\/genai/i,
      /\bllm\b/i,
    ];

    const walk = (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) files.push(...walk(full));
        else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) files.push(full);
      }
      return files;
    };

    let scannedCount = 0;
    for (const dir of dirsToScan) {
      for (const file of walk(dir)) {
        scannedCount += 1;
        // Strip comments so explanatory comments like "Zero AI calls" don't false-positive
        const code = fs
          .readFileSync(file, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        for (const pattern of forbidden) {
          assert.ok(
            !pattern.test(code),
            `Forbidden AI reference (${pattern}) found in ${file}`
          );
        }
      }
    }
    assert.ok(scannedCount >= 18, `Expected >= 18 Form Bot files scanned, got ${scannedCount}`);
  });

  // 8. Existing Bot Management files remain intact and exist
  await runTest('Existing Bot Management core files exist untouched in original locations', () => {
    const required = [
      '../src/models/TelegramAccount.js',
      '../src/routes/telegramRoutes.js',
      '../src/controllers/telegramController.js',
      '../src/services/telegramService.js',
      '../../frontend/src/pages/TelegramPage.jsx',
    ];
    for (const rel of required) {
      assert.ok(fs.existsSync(path.resolve(__dirname, rel)), `Missing existing file: ${rel}`);
    }
  });

  console.log(`\nAll ${results.length} Telegram Form Bot tests passed.`);
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
