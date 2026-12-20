import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Copy,
  Save,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { FORM_FIELD_TYPES, createEmptyField, getFieldTypeMeta } from '../utils/fieldTypes';
import FormPreview from './FormPreview';

const makeInitialDraft = (form) => ({
  _id: form?._id || null,
  title: form?.title || '',
  description: form?.description || '',
  triggerCommand: form?.triggerCommand || '',
  telegramAccount:
    typeof form?.telegramAccount === 'object' && form?.telegramAccount?._id
      ? form.telegramAccount._id
      : form?.telegramAccount || '',
  welcomeMessage:
    form?.welcomeMessage || 'Please answer a few quick questions to complete this form.',
  confirmationMessage:
    form?.confirmationMessage || 'Thank you! Your submission has been received.',
  showSummaryBeforeSubmit: form?.showSummaryBeforeSubmit !== false,
  allowMultipleSubmissions: form?.allowMultipleSubmissions !== false,
  status: form?.status || 'draft',
  fields: Array.isArray(form?.fields)
    ? form.fields.map((f, idx) => ({
        ...f,
        options: Array.isArray(f.options) ? f.options.map((o) => ({ ...o })) : [],
        validation: {
          minLength: f.validation?.minLength ?? null,
          maxLength: f.validation?.maxLength ?? null,
          min: f.validation?.min ?? null,
          max: f.validation?.max ?? null,
          pattern: f.validation?.pattern || '',
          customMessage: f.validation?.customMessage || '',
        },
        order: idx,
      }))
    : [],
});

export default function FormBuilder({ initialForm = null, bots = [], onSave, onCancel }) {
  const [draft, setDraft] = useState(() => makeInitialDraft(initialForm));
  const [selectedFieldId, setSelectedFieldId] = useState(
    () => (initialForm?.fields?.[0]?.id || null)
  );
  const [showPreview, setShowPreview] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectedField = draft.fields.find((f) => f.id === selectedFieldId) || null;
  const selectedMeta = selectedField ? getFieldTypeMeta(selectedField.type) : null;

  const updateDraft = (patch) => setDraft((prev) => ({ ...prev, ...patch }));

  const addField = (type) => {
    const newField = createEmptyField(type, draft.fields.length);
    setDraft((prev) => ({ ...prev, fields: [...prev.fields, newField] }));
    setSelectedFieldId(newField.id);
  };

  const updateField = (fieldId, patch) => {
    setDraft((prev) => ({
      ...prev,
      fields: prev.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
    }));
  };

  const updateFieldValidation = (fieldId, valPatch) => {
    setDraft((prev) => ({
      ...prev,
      fields: prev.fields.map((f) =>
        f.id === fieldId ? { ...f, validation: { ...(f.validation || {}), ...valPatch } } : f
      ),
    }));
  };

  const duplicateField = (index) => {
    const src = draft.fields[index];
    if (!src) return;
    const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const clone = {
      ...src,
      id: `fld_${uid}`,
      key: `${src.key}_copy`,
      label: `${src.label} (Copy)`,
      options: (src.options || []).map((o, i) => ({ ...o, id: `o${i + 1}_${uid}` })),
      validation: { ...(src.validation || {}) },
    };
    const next = [...draft.fields];
    next.splice(index + 1, 0, clone);
    setDraft((prev) => ({ ...prev, fields: next.map((f, i) => ({ ...f, order: i })) }));
    setSelectedFieldId(clone.id);
  };

  const deleteField = (index) => {
    const removed = draft.fields[index];
    const next = draft.fields.filter((_, i) => i !== index).map((f, i) => ({ ...f, order: i }));
    setDraft((prev) => ({ ...prev, fields: next }));
    if (removed?.id === selectedFieldId) {
      setSelectedFieldId(next[Math.max(0, index - 1)]?.id || null);
    }
  };

  const moveField = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= draft.fields.length) return;
    const next = [...draft.fields];
    [next[index], next[target]] = [next[target], next[index]];
    setDraft((prev) => ({ ...prev, fields: next.map((f, i) => ({ ...f, order: i })) }));
  };

  const addOption = (field) => {
    const uid = Math.random().toString(36).slice(2, 6);
    const label = `Option ${(field.options?.length || 0) + 1}`;
    updateField(field.id, {
      options: [...(field.options || []), { id: `o_${uid}`, label, value: label }],
    });
  };

  const updateOption = (field, optId, label) => {
    updateField(field.id, {
      options: (field.options || []).map((o) =>
        o.id === optId ? { ...o, label, value: label } : o
      ),
    });
  };

  const removeOption = (field, optId) => {
    const next = (field.options || []).filter((o) => o.id !== optId);
    updateField(field.id, { options: next });
  };

  const handleSave = async (publishNow = false) => {
    if (!draft.title.trim()) {
      toast.error('Please enter a form title.');
      return;
    }
    if (publishNow && draft.fields.length === 0) {
      toast.error('Add at least one field before publishing.');
      return;
    }
    for (let i = 0; i < draft.fields.length; i += 1) {
      const f = draft.fields[i];
      if (!f.label.trim()) {
        toast.error(`Field #${i + 1} needs a label.`);
        return;
      }
      if (getFieldTypeMeta(f.type).hasOptions && (!f.options || f.options.length === 0)) {
        toast.error(`Field "${f.label}" needs at least one option.`);
        return;
      }
    }

    setSaving(true);
    try {
      await onSave({
        ...draft,
        title: draft.title.trim(),
        telegramAccount: draft.telegramAccount || null,
        status: publishNow ? 'published' : draft.status,
      });
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0b101e] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/35 focus:border-[#FF6A00]';
  const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5';

  return (
    <div className="space-y-5">
      {/* Builder Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 whitespace-nowrap"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
              {draft._id ? 'Edit Form' : 'Create Form'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {draft.fields.length} field{draft.fields.length === 1 ? '' : 's'} · Deterministic validation
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 whitespace-nowrap"
          >
            {showPreview ? <EyeOff size={14} /> : <Eye size={14} />}
            {showPreview ? 'Hide Preview' : 'Preview'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-[#111827] text-xs font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Save Form
          </button>
          {draft.status !== 'published' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF6A00] hover:bg-[#e55f00] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              Save & Publish
            </button>
          )}
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className={`grid grid-cols-1 gap-6 ${showPreview ? 'xl:grid-cols-12' : ''}`}>
        <div className={`${showPreview ? 'xl:col-span-8' : ''} space-y-6`}>
          {/* Form Details Section */}
          <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Form Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Form Title *</label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => updateDraft({ title: e.target.value })}
                  placeholder="e.g. Course Registration Form"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Trigger Command (Optional)</label>
                <input
                  type="text"
                  value={draft.triggerCommand}
                  onChange={(e) => updateDraft({ triggerCommand: e.target.value })}
                  placeholder="e.g. /register"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Assign Connected Telegram Bot</label>
                <select
                  value={draft.telegramAccount}
                  onChange={(e) => updateDraft({ telegramAccount: e.target.value })}
                  className={inputCls}
                >
                  <option value="">Any Connected Bot</option>
                  {bots.map((bot) => (
                    <option key={bot._id} value={bot._id}>
                      {bot.botName || bot.botUsername} (@{bot.botUsername})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Short Description</label>
                <input
                  type="text"
                  value={draft.description}
                  onChange={(e) => updateDraft({ description: e.target.value })}
                  placeholder="Internal note or purpose of this form"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Welcome Message</label>
                <textarea
                  rows={2}
                  value={draft.welcomeMessage}
                  onChange={(e) => updateDraft({ welcomeMessage: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Confirmation Message</label>
                <textarea
                  rows={2}
                  value={draft.confirmationMessage}
                  onChange={(e) => updateDraft({ confirmationMessage: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showSummaryBeforeSubmit}
                  onChange={(e) => updateDraft({ showSummaryBeforeSubmit: e.target.checked })}
                  className="rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
                />
                Show submission summary & ask for confirmation
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowMultipleSubmissions}
                  onChange={(e) => updateDraft({ allowMultipleSubmissions: e.target.checked })}
                  className="rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
                />
                Allow multiple submissions per Telegram user
              </label>
            </div>
          </div>

          {/* Add Field Palette */}
          <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Add Field</h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">13 field types available</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {FORM_FIELD_TYPES.map((ft) => (
                <button
                  key={ft.type}
                  type="button"
                  onClick={() => addField(ft.type)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#FF6A00] hover:text-[#FF6A00] dark:hover:border-[#FF6A00] dark:hover:text-[#FF6A00] transition-colors whitespace-nowrap"
                >
                  <span className="truncate">{ft.label}</span>
                  <Plus size={13} className="shrink-0 opacity-60" />
                </button>
              ))}
            </div>
          </div>

          {/* Fields List & Selected Field Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Ordered Field List */}
            <div className="lg:col-span-5 space-y-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                Questions Order ({draft.fields.length})
              </h3>
              {draft.fields.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-white/15 text-center text-xs text-slate-500 dark:text-slate-400">
                  Select a field type above to add your first question.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-white/10 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] overflow-hidden">
                  {draft.fields.map((field, idx) => {
                    const isSelected = field.id === selectedFieldId;
                    const meta = getFieldTypeMeta(field.type);
                    return (
                      <div
                        key={field.id}
                        onClick={() => setSelectedFieldId(field.id)}
                        className={`p-3 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#FF6A00]/8 dark:bg-[#FF6A00]/12'
                            : 'hover:bg-slate-50 dark:hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              <span className="tabular-nums text-slate-400 mr-1.5">{idx + 1}.</span>
                              {field.label || 'Untitled Question'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {meta.label} · {field.required ? 'Required' : 'Optional'}
                            </p>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => moveField(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30"
                              aria-label="Move up"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveField(idx, 1)}
                              disabled={idx === draft.fields.length - 1}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30"
                              aria-label="Move down"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => duplicateField(idx)}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                              aria-label="Duplicate field"
                            >
                              <Copy size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteField(idx)}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600"
                              aria-label="Delete field"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Field Settings Editor */}
            <div className="lg:col-span-7">
              {!selectedField ? (
                <div className="p-8 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] text-center text-xs text-slate-500 dark:text-slate-400">
                  Select a question on the left to edit its label, options, and validation rules.
                </div>
              ) : (
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Field Settings
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{selectedMeta?.label}</p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedField.required}
                        onChange={(e) => updateField(selectedField.id, { required: e.target.checked })}
                        className="rounded border-slate-300 text-[#FF6A00] focus:ring-[#FF6A00]"
                      />
                      Required
                    </label>
                  </div>

                  <div>
                    <label className={labelCls}>Question Label *</label>
                    <input
                      type="text"
                      value={selectedField.label}
                      onChange={(e) => updateField(selectedField.id, { label: e.target.value })}
                      className={inputCls}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}>Field Key (for CSV)</label>
                      <input
                        type="text"
                        value={selectedField.key}
                        onChange={(e) => updateField(selectedField.id, { key: e.target.value })}
                        className={`${inputCls} font-mono text-xs`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Placeholder / Example</label>
                      <input
                        type="text"
                        value={selectedField.placeholder || ''}
                        onChange={(e) => updateField(selectedField.id, { placeholder: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>Description / Helper Text</label>
                    <textarea
                      rows={2}
                      value={selectedField.description || ''}
                      onChange={(e) => updateField(selectedField.id, { description: e.target.value })}
                      placeholder="Optional instruction shown below the question"
                      className={inputCls}
                    />
                  </div>

                  {selectedMeta?.hasOptions && (
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/10">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Custom Options
                        </label>
                        <button
                          type="button"
                          onClick={() => addOption(selectedField)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#FF6A00] hover:underline"
                        >
                          <Plus size={13} /> Add Option
                        </button>
                      </div>
                      <div className="space-y-2">
                        {(selectedField.options || []).map((opt) => (
                          <div key={opt.id} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={opt.label}
                              onChange={(e) => updateOption(selectedField, opt.id, e.target.value)}
                              className={inputCls}
                            />
                            <button
                              type="button"
                              onClick={() => removeOption(selectedField, opt.id)}
                              disabled={(selectedField.options || []).length <= 1}
                              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-30 shrink-0"
                              aria-label="Remove option"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Validation Rules */}
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-white/10">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Validation Rules
                    </p>
                    {selectedMeta?.supportsLength && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={labelCls}>Min Length</label>
                          <input
                            type="number"
                            min={0}
                            value={selectedField.validation?.minLength ?? ''}
                            onChange={(e) =>
                              updateFieldValidation(selectedField.id, {
                                minLength: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Max Length</label>
                          <input
                            type="number"
                            min={1}
                            value={selectedField.validation?.maxLength ?? ''}
                            onChange={(e) =>
                              updateFieldValidation(selectedField.id, {
                                maxLength: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                      </div>
                    )}
                    {selectedMeta?.supportsNumeric && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={labelCls}>Minimum Value</label>
                          <input
                            type="number"
                            value={selectedField.validation?.min ?? ''}
                            onChange={(e) =>
                              updateFieldValidation(selectedField.id, {
                                min: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Maximum Value</label>
                          <input
                            type="number"
                            value={selectedField.validation?.max ?? ''}
                            onChange={(e) =>
                              updateFieldValidation(selectedField.id, {
                                max: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                      </div>
                    )}
                    {selectedMeta?.supportsPattern && (
                      <div>
                        <label className={labelCls}>Custom Regex Pattern (Optional)</label>
                        <input
                          type="text"
                          value={selectedField.validation?.pattern || ''}
                          onChange={(e) =>
                            updateFieldValidation(selectedField.id, { pattern: e.target.value })
                          }
                          placeholder="e.g. ^[A-Z]{2}-\d{4}$"
                          className={`${inputCls} font-mono text-xs`}
                        />
                      </div>
                    )}
                    <div>
                      <label className={labelCls}>Custom Error Message</label>
                      <input
                        type="text"
                        value={selectedField.validation?.customMessage || ''}
                        onChange={(e) =>
                          updateFieldValidation(selectedField.id, { customMessage: e.target.value })
                        }
                        placeholder="Shown when a user enters an invalid answer"
                        className={inputCls}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Live Preview Column */}
        {showPreview && (
          <div className="xl:col-span-4">
            <div className="xl:sticky xl:top-6">
              <FormPreview form={draft} onClose={() => setShowPreview(false)} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
