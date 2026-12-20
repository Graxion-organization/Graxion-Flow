import React, { useState, useEffect, useCallback } from 'react';
import { RotateCcw, Send, ArrowLeft, Check, X } from 'lucide-react';
import { validatePreviewResponse } from '../utils/fieldTypes';

/**
 * Interactive deterministic Telegram chat preview for testing a Form Bot form.
 * Runs 100% locally with zero AI or external API calls.
 */
export default function FormPreview({ form, onClose }) {
  const fields = Array.isArray(form?.fields) ? form.fields : [];
  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState('collecting'); // collecting | confirming | completed | cancelled
  const [answers, setAnswers] = useState({});
  const [multiDraft, setMultiDraft] = useState([]);
  const [inputVal, setInputVal] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [transcript, setTranscript] = useState([]);

  const welcomeMessage = form?.welcomeMessage || 'Welcome! Please answer the questions below.';
  const formTitle = form?.title;

  const resetPreview = useCallback(() => {
    setStepIndex(0);
    setPhase(fields.length > 0 ? 'collecting' : 'empty');
    setAnswers({});
    setMultiDraft([]);
    setInputVal('');
    setErrorMsg('');
    setTranscript([
      {
        role: 'bot',
        text: welcomeMessage,
      },
    ]);
  }, [fields.length, welcomeMessage]);

  useEffect(() => {
    resetPreview();
  }, [resetPreview, formTitle]);

  const currentField = fields[stepIndex] || null;

  const advance = (field, result) => {
    const nextAnswers = {
      ...answers,
      [field.id]: {
        label: field.label,
        value: result.value,
        displayValue: result.displayValue,
      },
    };
    setAnswers(nextAnswers);
    setMultiDraft([]);
    setInputVal('');
    setErrorMsg('');
    setTranscript((prev) => [
      ...prev,
      { role: 'user', text: result.displayValue || 'Skipped' },
    ]);

    const nextIdx = stepIndex + 1;
    if (nextIdx < fields.length) {
      setStepIndex(nextIdx);
      setPhase('collecting');
    } else if (form?.showSummaryBeforeSubmit !== false) {
      setPhase('confirming');
    } else {
      setPhase('completed');
      setTranscript((prev) => [
        ...prev,
        { role: 'bot', text: form?.confirmationMessage || 'Thank you! Your submission has been received.' },
      ]);
    }
  };

  const handleSubmitText = (e) => {
    e?.preventDefault();
    if (!currentField) return;
    const res = validatePreviewResponse(currentField, inputVal);
    if (!res.valid) {
      setErrorMsg(res.error);
      return;
    }
    advance(currentField, res);
  };

  const handlePickOption = (val) => {
    if (!currentField) return;
    const res = validatePreviewResponse(currentField, val);
    if (!res.valid) {
      setErrorMsg(res.error);
      return;
    }
    advance(currentField, res);
  };

  const handleToggleMulti = (val) => {
    setMultiDraft((prev) =>
      prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val]
    );
    setErrorMsg('');
  };

  const handleDoneMulti = () => {
    if (!currentField) return;
    const res = validatePreviewResponse(currentField, multiDraft);
    if (!res.valid) {
      setErrorMsg(res.error);
      return;
    }
    advance(currentField, res);
  };

  const handleBack = () => {
    setErrorMsg('');
    if (phase === 'confirming') {
      const target = Math.max(0, fields.length - 1);
      setStepIndex(target);
      setPhase('collecting');
      return;
    }
    if (stepIndex > 0) {
      const prevIdx = stepIndex - 1;
      setStepIndex(prevIdx);
      const prevField = fields[prevIdx];
      setMultiDraft(Array.isArray(answers[prevField?.id]?.value) ? answers[prevField.id].value : []);
      setPhase('collecting');
    }
  };

  const handleCancel = () => {
    setPhase('cancelled');
    setErrorMsg('');
    setTranscript((prev) => [...prev, { role: 'bot', text: 'Form cancelled.' }]);
  };

  const handleConfirm = () => {
    setPhase('completed');
    setTranscript((prev) => [
      ...prev,
      { role: 'bot', text: form?.confirmationMessage || 'Thank you! Your submission has been received.' },
    ]);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0f172a] overflow-hidden flex flex-col h-full">
      {/* Preview Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#111827]">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Telegram Preview
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {form?.title || 'Untitled Form'} · Interactive Simulation
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={resetPreview}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <RotateCcw size={13} /> Restart
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10"
              aria-label="Close preview"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Chat Viewport */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-100/70 dark:bg-[#0b101e] min-h-[340px] max-h-[520px]">
        {transcript.map((item, idx) => (
          <div
            key={idx}
            className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                item.role === 'user'
                  ? 'bg-[#FF6A00] text-white rounded-br-sm'
                  : 'bg-white dark:bg-[#1e293b] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-white/10 rounded-bl-sm'
              }`}
            >
              {item.text}
            </div>
          </div>
        ))}

        {fields.length === 0 && (
          <div className="text-center py-10 text-xs text-slate-500 dark:text-slate-400">
            Add at least one field to preview the Telegram conversation flow.
          </div>
        )}

        {phase === 'collecting' && currentField && (
          <div className="space-y-2 max-w-[92%]">
            <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-white/10 rounded-2xl rounded-bl-sm p-3.5 text-xs space-y-1.5">
              {errorMsg && (
                <p className="text-rose-600 dark:text-rose-400 font-medium pb-1 border-b border-slate-100 dark:border-white/10">
                  {errorMsg}
                </p>
              )}
              <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                Question {stepIndex + 1} of {fields.length}
              </p>
              <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                {currentField.label}
                {currentField.required ? ' *' : ' (Optional)'}
              </p>
              {currentField.description && (
                <p className="text-slate-600 dark:text-slate-300">{currentField.description}</p>
              )}
              {currentField.placeholder && (
                <p className="text-slate-400 dark:text-slate-500">Example: {currentField.placeholder}</p>
              )}
            </div>

            {/* Simulated Inline Keyboard */}
            <div className="space-y-1.5">
              {(currentField.type === 'dropdown' || currentField.type === 'single_choice') &&
                (currentField.options || []).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handlePickOption(opt.value)}
                    className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white transition-colors"
                  >
                    {opt.label}
                  </button>
                ))}

              {currentField.type === 'multiple_choice' && (
                <>
                  {(currentField.options || []).map((opt) => {
                    const checked = multiDraft.includes(opt.value);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleToggleMulti(opt.value)}
                        className={`w-full py-2 px-3 rounded-xl text-xs font-medium transition-colors flex items-center justify-center gap-2 ${
                          checked
                            ? 'bg-emerald-600 text-white'
                            : 'bg-sky-600/90 hover:bg-sky-600 text-white'
                        }`}
                      >
                        {checked && <Check size={13} />} {opt.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={handleDoneMulti}
                    className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 transition-colors"
                  >
                    Done ({multiDraft.length} selected)
                  </button>
                </>
              )}

              {currentField.type === 'yes_no' && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePickOption('Yes')}
                    className="py-2 px-3 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePickOption('No')}
                    className="py-2 px-3 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white"
                  >
                    No
                  </button>
                </div>
              )}

              {currentField.type === 'telegram_username' && (
                <button
                  type="button"
                  onClick={() => handlePickOption('@demo_user')}
                  className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white"
                >
                  Use @demo_user
                </button>
              )}

              {currentField.type === 'account_id' && (
                <button
                  type="button"
                  onClick={() => handlePickOption('104829301')}
                  className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white"
                >
                  Use Telegram ID: 104829301
                </button>
              )}

              {/* Navigation Buttons */}
              <div className="flex items-center gap-1.5">
                {stepIndex > 0 && (
                  <button
                    type="button"
                    onClick={handleBack}
                    className="flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-white/15 inline-flex items-center justify-center gap-1"
                  >
                    <ArrowLeft size={12} /> Back
                  </button>
                )}
                {!currentField.required && currentField.type !== 'multiple_choice' && (
                  <button
                    type="button"
                    onClick={() => advance(currentField, { value: '', displayValue: '—' })}
                    className="flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-white/15"
                  >
                    Skip
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancel}
                  className="flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'confirming' && (
          <div className="space-y-2 max-w-[92%]">
            <div className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-white/10 rounded-2xl rounded-bl-sm p-3.5 text-xs space-y-2">
              <p className="font-semibold text-slate-900 dark:text-slate-100">Review Your Submission</p>
              <div className="space-y-1 text-slate-600 dark:text-slate-300">
                {fields.map((f, i) => (
                  <p key={f.id} className="truncate">
                    <span className="tabular-nums text-slate-400">{i + 1}.</span> {f.label}:{' '}
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {answers[f.id]?.displayValue || '—'}
                    </span>
                  </p>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={handleConfirm}
              className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Confirm & Submit
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleBack}
                className="py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleCancel}
                className="py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {(phase === 'completed' || phase === 'cancelled') && (
          <div className="pt-2">
            <button
              type="button"
              onClick={resetPreview}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900"
            >
              Run Preview Again
            </button>
          </div>
        )}
      </div>

      {/* Text Composer for free-entry steps */}
      {phase === 'collecting' &&
        currentField &&
        !['dropdown', 'single_choice', 'multiple_choice', 'yes_no'].includes(currentField.type) && (
          <form
            onSubmit={handleSubmitText}
            className="flex items-center gap-2 p-3 border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827]"
          >
            <input
              type="text"
              value={inputVal}
              onChange={(e) => {
                setInputVal(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              placeholder={currentField.placeholder || 'Type a sample response...'}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0b101e] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/40"
            />
            <button
              type="submit"
              className="p-2 rounded-xl bg-[#FF6A00] hover:bg-[#e55f00] text-white shrink-0"
              aria-label="Send sample reply"
            >
              <Send size={14} />
            </button>
          </form>
        )}
    </div>
  );
}
