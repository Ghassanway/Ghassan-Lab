import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  formatAnswerDisplay,
  getQuestionTypeLabel,
  normalizeNumericValue,
  parseJsonStringArray,
  parseMatchingPairs,
  type Question,
  type QuestionType,
  type QuizSettings,
} from '../shared/quizLogic';
import type { QuestionDraftPayload, QuizSettingsUpdatePayload } from '../utils/api';

const EXAM_DURATION_PRESETS = [30, 40, 45, 50] as const;

function formatRemainingWindow(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

interface TeacherQuestionsTabProps {
  settings: QuizSettings;
  questions: Question[];
  onSaveSettings: (next: QuizSettingsUpdatePayload) => Promise<void>;
  onCreateQuestion: (payload: QuestionDraftPayload) => Promise<void>;
  onUpdateQuestion: (id: string, payload: QuestionDraftPayload) => Promise<void>;
  onDeleteQuestion: (id: string) => Promise<void>;
  onMoveQuestion: (id: string, direction: 'up' | 'down') => Promise<void>;
  onRestoreSamples: () => Promise<void>;
}

export function TeacherQuestionsTab({
  settings,
  questions,
  onSaveSettings,
  onCreateQuestion,
  onUpdateQuestion,
  onDeleteQuestion,
  onMoveQuestion,
  onRestoreSamples,
}: TeacherQuestionsTabProps) {
  // Settings state
  const [quizTitle, setQuizTitle] = useState(settings.quizTitle);
  const [quizSubtitle, setQuizSubtitle] = useState(settings.quizSubtitle);
  const [isActive, setIsActive] = useState(settings.isActive);
  const [preventDuplicateAttempts, setPreventDuplicateAttempts] = useState(
    settings.preventDuplicateAttempts
  );
  const [useExamTimer, setUseExamTimer] = useState(
    Boolean(settings.examDurationMinutes && settings.examDurationMinutes > 0)
  );
  const [examDurationMinutes, setExamDurationMinutes] = useState(
    settings.examDurationMinutes && settings.examDurationMinutes > 0
      ? settings.examDurationMinutes
      : 40
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setQuizTitle(settings.quizTitle);
    setQuizSubtitle(settings.quizSubtitle);
    setIsActive(settings.isActive);
    setPreventDuplicateAttempts(settings.preventDuplicateAttempts);
    setUseExamTimer(Boolean(settings.examDurationMinutes && settings.examDurationMinutes > 0));
    if (settings.examDurationMinutes && settings.examDurationMinutes > 0) {
      setExamDurationMinutes(settings.examDurationMinutes);
    }
  }, [settings]);

  useEffect(() => {
    if (!settings.isActive || !settings.examClosesAt) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [settings.isActive, settings.examClosesAt]);

  // Question form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [qType, setQType] = useState<QuestionType>('true_false');
  const [qPrompt, setQPrompt] = useState('');
  const [qOptions, setQOptions] = useState<string[]>(['', '', '', '']);
  const [qCorrectAnswer, setQCorrectAnswer] = useState('true');
  const [qMultiSelected, setQMultiSelected] = useState<string[]>([]);
  const [qMatchPairs, setQMatchPairs] = useState<Array<{ left: string; right: string }>>([
    { left: '', right: '' },
    { left: '', right: '' },
    { left: '', right: '' },
  ]);
  const [qOrderItems, setQOrderItems] = useState<string[]>(['', '', '']);
  const [qPoints, setQPoints] = useState(2);
  const [qTimeSeconds, setQTimeSeconds] = useState(25);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);

  function resetQuestionForm(nextType: QuestionType = 'true_false') {
    setEditingId(null);
    setQType(nextType);
    setQPrompt('');
    setQOptions(['', '', '', '']);
    setQCorrectAnswer(nextType === 'true_false' ? 'true' : '');
    setQMultiSelected([]);
    setQMatchPairs([
      { left: '', right: '' },
      { left: '', right: '' },
      { left: '', right: '' },
    ]);
    setQOrderItems(['', '', '']);
    setQPoints(2);
    setQTimeSeconds(25);
    setFormError(null);
  }

  function handleTypeSwitch(nextType: QuestionType) {
    setQType(nextType);
    setFormError(null);
    if (nextType === 'true_false') {
      setQCorrectAnswer('true');
    } else {
      setQCorrectAnswer('');
    }
    setQMultiSelected([]);
  }

  function startEditQuestion(q: Question) {
    setEditingId(q.id);
    setQType(q.type);
    setQPrompt(q.prompt);
    setQPoints(q.points);
    setQTimeSeconds(q.timeLimitSeconds);
    setFormError(null);

    if (q.type === 'multiple_choice' || q.type === 'multiple_select') {
      const padded = [...(q.options ?? [])];
      while (padded.length < 4) padded.push('');
      setQOptions(padded);
      setQCorrectAnswer(q.correctAnswer);
      setQMultiSelected(
        q.type === 'multiple_select' ? parseJsonStringArray(q.correctAnswer) : []
      );
    } else if (q.type === 'matching') {
      const pairs = parseMatchingPairs(q.correctAnswer);
      setQMatchPairs(
        pairs.length >= 2
          ? pairs
          : [
              { left: '', right: '' },
              { left: '', right: '' },
            ]
      );
      setQOptions(['', '', '', '']);
      setQCorrectAnswer(q.correctAnswer);
    } else if (q.type === 'ordering') {
      const items = parseJsonStringArray(q.correctAnswer);
      setQOrderItems(items.length >= 2 ? items : ['', '', '']);
      setQOptions(['', '', '', '']);
      setQCorrectAnswer(q.correctAnswer);
    } else {
      setQOptions(['', '', '', '']);
      setQCorrectAnswer(q.correctAnswer);
      setQMultiSelected([]);
    }
  }

  async function saveSettingsWithOptions(resetExamTimer = false) {
    setSettingsSaving(true);
    setSettingsSavedMsg(null);
    try {
      const clampedDuration = useExamTimer
        ? Math.max(1, Math.min(480, Math.round(Number(examDurationMinutes) || 40)))
        : null;
      await onSaveSettings({
        quizTitle: quizTitle.trim(),
        quizSubtitle: quizSubtitle.trim(),
        isActive,
        preventDuplicateAttempts,
        examDurationMinutes: clampedDuration,
        resetExamTimer,
      });
      setSettingsSavedMsg(
        resetExamTimer ? 'تمت إعادة ضبط مؤقت الامتحان.' : 'تم حفظ إعدادات الاختبار.'
      );
    } finally {
      setSettingsSaving(false);
    }
  }

  async function handleSaveSettingsSubmit(e: FormEvent) {
    e.preventDefault();
    await saveSettingsWithOptions(false);
  }

  async function handleQuestionSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (qPrompt.trim().length < 3) {
      setFormError('يرجى كتابة نص السؤال (3 أحرف على الأقل).');
      return;
    }

    let payload: QuestionDraftPayload;

    if (qType === 'true_false') {
      payload = {
        type: 'true_false',
        prompt: qPrompt.trim(),
        correctAnswer: qCorrectAnswer === 'false' ? 'false' : 'true',
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 20,
      };
    } else if (qType === 'multiple_choice') {
      const cleanedOptions = qOptions.map((o) => o.trim()).filter(Boolean);
      if (cleanedOptions.length < 2) {
        setFormError('يرجى إدخال اختيارين على الأقل.');
        return;
      }
      if (!cleanedOptions.includes(qCorrectAnswer.trim())) {
        setFormError('يرجى تحديد الاختيار الصحيح من القائمة.');
        return;
      }
      payload = {
        type: 'multiple_choice',
        prompt: qPrompt.trim(),
        options: cleanedOptions,
        correctAnswer: qCorrectAnswer.trim(),
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 25,
      };
    } else if (qType === 'multiple_select') {
      const cleanedOptions = qOptions.map((o) => o.trim()).filter(Boolean);
      if (cleanedOptions.length < 2) {
        setFormError('يرجى إدخال اختيارين على الأقل.');
        return;
      }
      const validSelected = Array.from(
        new Set(qMultiSelected.map((s) => s.trim()).filter((s) => cleanedOptions.includes(s)))
      );
      if (validSelected.length === 0) {
        setFormError('يرجى تحديد إجابة صحيحة واحدة على الأقل.');
        return;
      }
      payload = {
        type: 'multiple_select',
        prompt: qPrompt.trim(),
        options: cleanedOptions,
        correctAnswer: JSON.stringify(validSelected),
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 30,
      };
    } else if (qType === 'matching') {
      const cleanedPairs = qMatchPairs
        .map((p) => ({ left: p.left.trim(), right: p.right.trim() }))
        .filter((p) => p.left && p.right);
      if (cleanedPairs.length < 2) {
        setFormError('يرجى إدخال صفين مكتملين على الأقل للتوصيل.');
        return;
      }
      payload = {
        type: 'matching',
        prompt: qPrompt.trim(),
        options: cleanedPairs.map((p) => p.left),
        correctAnswer: JSON.stringify(cleanedPairs),
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 40,
      };
    } else if (qType === 'ordering') {
      const cleanedItems = qOrderItems.map((item) => item.trim()).filter(Boolean);
      if (cleanedItems.length < 2) {
        setFormError('يرجى إدخال عنصرين على الأقل بالترتيب الصحيح.');
        return;
      }
      payload = {
        type: 'ordering',
        prompt: qPrompt.trim(),
        correctAnswer: JSON.stringify(cleanedItems),
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 35,
      };
    } else if (qType === 'numeric') {
      const normalized = normalizeNumericValue(qCorrectAnswer);
      if (!normalized) {
        setFormError('يرجى إدخال رقم صحيح أو عشري صالح (مثال: 60 أو 3.5).');
        return;
      }
      payload = {
        type: 'numeric',
        prompt: qPrompt.trim(),
        correctAnswer: normalized,
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 25,
      };
    } else {
      if (!qCorrectAnswer.trim()) {
        setFormError('يرجى كتابة الإجابة الصحيحة للفراغ.');
        return;
      }
      payload = {
        type: 'fill_blank',
        prompt: qPrompt.trim(),
        correctAnswer: qCorrectAnswer.trim(),
        points: Number(qPoints) || 1,
        timeLimitSeconds: Number(qTimeSeconds) || 30,
      };
    }

    setFormSaving(true);
    try {
      if (editingId) {
        await onUpdateQuestion(editingId, payload);
      } else {
        await onCreateQuestion(payload);
      }
      resetQuestionForm(qType);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ السؤال.');
    } finally {
      setFormSaving(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="teacher-questions-tab">
      {/* Quiz Settings Panel */}
      <form
        onSubmit={handleSaveSettingsSubmit}
        className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-50">إعدادات الاختبار</h2>
          {settingsSavedMsg && (
            <span className="text-xs font-semibold text-emerald-400">{settingsSavedMsg}</span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="quiz-title-input" className="block text-xs font-semibold text-slate-300 mb-1">
              عنوان الاختبار
            </label>
            <input
              id="quiz-title-input"
              type="text"
              value={quizTitle}
              onChange={(e) => setQuizTitle(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="quiz-subtitle-input" className="block text-xs font-semibold text-slate-300 mb-1">
              وصف مختصر للطالب
            </label>
            <input
              id="quiz-subtitle-input"
              type="text"
              value={quizSubtitle}
              onChange={(e) => setQuizSubtitle(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-sky-500 rounded"
              />
              <span>تفعيل الاختبار للطلاب</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={preventDuplicateAttempts}
                onChange={(e) => setPreventDuplicateAttempts(e.target.checked)}
                className="w-4 h-4 accent-sky-500 rounded"
              />
              <span>منع تكرار الاختبار لنفس الطالب</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={settingsSaving}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-60 text-slate-100 text-xs sm:text-sm font-semibold rounded-lg transition-colors"
          >
            {settingsSaving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
          </button>
        </div>

        {/* Auto-Close Exam Duration Window */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={useExamTimer}
                onChange={(e) => setUseExamTimer(e.target.checked)}
                className="w-4 h-4 accent-sky-500 rounded"
              />
              <Clock className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <span>تحديد وقت لبقاء الامتحان مفتوحاً (يُغلق تلقائياً عند انتهاء الوقت)</span>
            </label>

            {settings.isActive &&
              settings.examClosesAt &&
              Date.parse(settings.examClosesAt) > nowMs && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono-num">
                    يُغلق تلقائياً خلال: {formatRemainingWindow(Date.parse(settings.examClosesAt) - nowMs)}
                  </span>
                  <button
                    type="button"
                    disabled={settingsSaving}
                    onClick={() => void saveSettingsWithOptions(true)}
                    className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
                  >
                    إعادة ضبط الوقت الآن
                  </button>
                </div>
              )}
          </div>

          {useExamTimer && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {EXAM_DURATION_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setExamDurationMinutes(mins)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      examDurationMinutes === mins
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {mins} دقيقة
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="exam-duration-minutes"
                  className="text-xs text-slate-400 whitespace-nowrap"
                >
                  أو مدة مخصصة (بالدقائق):
                </label>
                <input
                  id="exam-duration-minutes"
                  type="number"
                  min={1}
                  max={480}
                  value={examDurationMinutes}
                  onChange={(e) => setExamDurationMinutes(Number(e.target.value))}
                  className="w-20 px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono-num text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          )}
        </div>
      </form>

      {/* Add / Edit Question Form */}
      <form
        onSubmit={handleQuestionSubmit}
        className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-50">
            {editingId ? 'تعديل السؤال المحدد' : 'إضافة سؤال جديد'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={() => resetQuestionForm('true_false')}
              className="text-xs font-semibold text-slate-400 hover:text-slate-100"
            >
              إلغاء التعديل
            </button>
          )}
        </div>

        {/* Question Type Selector */}
        <div>
          <span className="block text-xs font-semibold text-slate-300 mb-1.5">نموذج السؤال</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {(
              [
                { value: 'true_false', label: 'صح وخطأ' },
                { value: 'multiple_choice', label: 'اختيار من متعدد' },
                { value: 'multiple_select', label: 'أكثر من إجابة' },
                { value: 'matching', label: 'توصيل / مطابقة' },
                { value: 'ordering', label: 'ترتيب صحيح' },
                { value: 'numeric', label: 'إجابة رقمية' },
              ] as const
            ).map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => handleTypeSwitch(item.value)}
                className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors ${
                  qType === item.value
                    ? 'bg-sky-950/70 border-sky-500 text-sky-200'
                    : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Prompt */}
        <div>
          <label htmlFor="question-prompt" className="block text-xs font-semibold text-slate-300 mb-1">
            نص السؤال
          </label>
          <input
            id="question-prompt"
            type="text"
            value={qPrompt}
            onChange={(e) => setQPrompt(e.target.value)}
            placeholder={
              qType === 'fill_blank'
                ? 'مثال: عاصمة مصر هي ____'
                : 'اكتب نص السؤال هنا...'
            }
            className="w-full min-h-[44px] px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        {/* Conditional Correct Answer Inputs */}
        {qType === 'true_false' && (
          <div>
            <span className="block text-xs font-semibold text-slate-300 mb-1.5">الإجابة الصحيحة</span>
            <div className="grid grid-cols-2 gap-3 max-w-xs">
              {[
                { value: 'true', label: 'صح' },
                { value: 'false', label: 'خطأ' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setQCorrectAnswer(opt.value)}
                  className={`min-h-[42px] px-4 py-2 rounded-lg border text-sm font-semibold ${
                    qCorrectAnswer === opt.value
                      ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300'
                      : 'bg-slate-950 border-slate-700 text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {qType === 'fill_blank' && (
          <div>
            <label htmlFor="blank-correct-answer" className="block text-xs font-semibold text-slate-300 mb-1">
              الإجابة الصحيحة للفراغ
            </label>
            <input
              id="blank-correct-answer"
              type="text"
              value={qCorrectAnswer}
              onChange={(e) => setQCorrectAnswer(e.target.value)}
              placeholder="مثال: القاهرة، مدينة القاهرة"
              className="w-full min-h-[44px] px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <p className="text-xs text-slate-400 mt-1">
              يمكنك كتابة أكثر من صيغة مقبولة مفصولة بفاصلة (،). يتجاهل النظام التشكيل والهمزات تلقائياً.
            </p>
          </div>
        )}

        {qType === 'multiple_choice' && (
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold text-slate-300">
              الاختيارات (حدد الدائرة بجانب الإجابة الصحيحة)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {qOptions.map((optVal, idx) => {
                const isSelectedCorrect = optVal.trim() !== '' && qCorrectAnswer === optVal.trim();
                return (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="mc-correct-radio"
                      aria-label={`تحديد الاختيار ${idx + 1} كإجابة صحيحة`}
                      checked={isSelectedCorrect}
                      disabled={!optVal.trim()}
                      onChange={() => setQCorrectAnswer(optVal.trim())}
                      className="w-4 h-4 accent-emerald-500 shrink-0"
                    />
                    <input
                      type="text"
                      value={optVal}
                      onChange={(e) => {
                        const updated = [...qOptions];
                        const prevVal = updated[idx].trim();
                        updated[idx] = e.target.value;
                        setQOptions(updated);
                        if (qCorrectAnswer === prevVal) {
                          setQCorrectAnswer(e.target.value.trim());
                        }
                      }}
                      placeholder={`الاختيار ${idx + 1}${idx >= 2 ? ' (اختياري)' : ''}`}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {qType === 'multiple_select' && (
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold text-slate-300">
              الاختيارات (حدّد المربعات بجانب جميع الإجابات الصحيحة)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {qOptions.map((optVal, idx) => {
                const trimmed = optVal.trim();
                const isChecked = trimmed !== '' && qMultiSelected.includes(trimmed);
                return (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      aria-label={`تحديد الاختيار ${idx + 1} ضمن الإجابات الصحيحة`}
                      checked={isChecked}
                      disabled={!trimmed}
                      onChange={(e) => {
                        if (!trimmed) return;
                        if (e.target.checked) {
                          setQMultiSelected((prev) => Array.from(new Set([...prev, trimmed])));
                        } else {
                          setQMultiSelected((prev) => prev.filter((item) => item !== trimmed));
                        }
                      }}
                      className="w-4 h-4 accent-emerald-500 shrink-0 rounded"
                    />
                    <input
                      type="text"
                      value={optVal}
                      onChange={(e) => {
                        const updated = [...qOptions];
                        const prevVal = updated[idx].trim();
                        const nextVal = e.target.value;
                        updated[idx] = nextVal;
                        setQOptions(updated);
                        if (prevVal && qMultiSelected.includes(prevVal)) {
                          setQMultiSelected((prev) =>
                            nextVal.trim()
                              ? prev.map((item) => (item === prevVal ? nextVal.trim() : item))
                              : prev.filter((item) => item !== prevVal)
                          );
                        }
                      }}
                      placeholder={`الاختيار ${idx + 1}${idx >= 2 ? ' (اختياري)' : ''}`}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {qType === 'matching' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">
                أزواج المطابقة (العنصر وما يطابقه — يخلط النظام العمود الثاني تلقائياً للطالب)
              </span>
              {qMatchPairs.length < 6 && (
                <button
                  type="button"
                  onClick={() => setQMatchPairs((prev) => [...prev, { left: '', right: '' }])}
                  className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                >
                  + إضافة صف
                </button>
              )}
            </div>
            <div className="space-y-2">
              {qMatchPairs.map((pair, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-center">
                  <input
                    type="text"
                    value={pair.left}
                    onChange={(e) => {
                      const next = [...qMatchPairs];
                      next[idx] = { ...next[idx], left: e.target.value };
                      setQMatchPairs(next);
                    }}
                    placeholder={`العنصر ${idx + 1} (مثال: مصر)`}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <input
                    type="text"
                    value={pair.right}
                    onChange={(e) => {
                      const next = [...qMatchPairs];
                      next[idx] = { ...next[idx], right: e.target.value };
                      setQMatchPairs(next);
                    }}
                    placeholder={`المطابق له (مثال: القاهرة)`}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {qMatchPairs.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setQMatchPairs((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="px-2.5 py-2 text-xs text-red-400 hover:text-red-300 border border-slate-800 rounded-lg"
                    >
                      حذف
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {qType === 'ordering' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">
                اكتب العناصر بالترتيب الصحيح من 1 إلى {qOrderItems.length} (سيبعثرها النظام للطالب تلقائياً)
              </span>
              {qOrderItems.length < 6 && (
                <button
                  type="button"
                  onClick={() => setQOrderItems((prev) => [...prev, ''])}
                  className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                >
                  + إضافة عنصر
                </button>
              )}
            </div>
            <div className="space-y-2">
              {qOrderItems.map((itemVal, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-6 text-center text-xs font-mono-num font-bold text-slate-400">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    value={itemVal}
                    onChange={(e) => {
                      const next = [...qOrderItems];
                      next[idx] = e.target.value;
                      setQOrderItems(next);
                    }}
                    placeholder={`الخطوة أو العنصر رقم ${idx + 1}`}
                    className="flex-1 min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {qOrderItems.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setQOrderItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="px-2.5 py-2 text-xs text-red-400 hover:text-red-300 border border-slate-800 rounded-lg"
                    >
                      حذف
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {qType === 'numeric' && (
          <div>
            <label htmlFor="numeric-correct-answer" className="block text-xs font-semibold text-slate-300 mb-1">
              الإجابة الرقمية الصحيحة
            </label>
            <input
              id="numeric-correct-answer"
              type="text"
              inputMode="decimal"
              value={qCorrectAnswer}
              onChange={(e) => setQCorrectAnswer(e.target.value)}
              placeholder="مثال: 60 أو 3.5"
              className="w-full max-w-xs min-h-[44px] px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm font-mono-num text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <p className="text-xs text-slate-400 mt-1">
              يقبل النظام الأرقام العربية (١٢٣) والإنجليزية (123) والأرقام العشرية تلقائياً دون أي خطأ إملائي.
            </p>
          </div>
        )}

        {/* Timer & Points */}
        <div className="grid grid-cols-2 gap-4 max-w-md">
          <div>
            <label htmlFor="question-timer-sec" className="block text-xs font-semibold text-slate-300 mb-1">
              الوقت المحدد (بالثواني)
            </label>
            <input
              id="question-timer-sec"
              type="number"
              min={5}
              max={600}
              value={qTimeSeconds}
              onChange={(e) => setQTimeSeconds(Number(e.target.value))}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm font-mono-num text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="question-points" className="block text-xs font-semibold text-slate-300 mb-1">
              الدرجة
            </label>
            <input
              id="question-points"
              type="number"
              min={1}
              max={100}
              value={qPoints}
              onChange={(e) => setQPoints(Number(e.target.value))}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm font-mono-num text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {formError && (
          <p role="alert" className="text-sm text-red-300 bg-red-950/60 border border-red-800 rounded-lg px-3.5 py-2">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={formSaving}
          className="px-5 py-2.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{formSaving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'إضافة السؤال للاختبار'}</span>
        </button>
      </form>

      {/* Questions List */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-50">
            قائمة الأسئلة ({questions.length})
          </h2>

          {!confirmRestore ? (
            <button
              type="button"
              onClick={() => setConfirmRestore(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>استعادة الأسئلة التجريبية</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onRestoreSamples();
                  setConfirmRestore(false);
                }}
                className="px-3 py-1.5 bg-sky-600 text-white text-xs font-semibold rounded-md"
              >
                تأكيد الاستعادة
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestore(false)}
                className="px-3 py-1.5 bg-slate-800 text-slate-200 text-xs rounded-md"
              >
                إلغاء
              </button>
            </div>
          )}
        </div>

        {questions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            لا توجد أسئلة حالياً. أضف سؤالاً من النموذج أعلاه ليتمكن الطلاب من بدء الاختبار.
          </div>
        ) : (
          <ul className="divide-y divide-slate-800">
            {questions.map((q, idx) => (
              <li key={q.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono-num font-semibold text-slate-200">#{idx + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span>{getQuestionTypeLabel(q.type)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{q.timeLimitSeconds} ثانية</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{q.points} درجة</span>
                  </div>
                  <p className="text-sm sm:text-base font-semibold text-slate-100">{q.prompt}</p>
                  <p className="text-xs text-emerald-400 font-medium">
                    الإجابة الصحيحة: {formatAnswerDisplay(q.type, q.correctAnswer, false)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label={`تحريك السؤال ${idx + 1} للأعلى`}
                    disabled={idx === 0}
                    onClick={() => onMoveQuestion(q.id, 'up')}
                    className="p-2 border border-slate-700 rounded-lg text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`تحريك السؤال ${idx + 1} للأسفل`}
                    disabled={idx === questions.length - 1}
                    onClick={() => onMoveQuestion(q.id, 'down')}
                    className="p-2 border border-slate-700 rounded-lg text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`تعديل السؤال ${idx + 1}`}
                    onClick={() => startEditQuestion(q)}
                    className="p-2 border border-slate-700 rounded-lg text-sky-400 hover:bg-slate-800"
                  >
                    <Pencil className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`حذف السؤال ${idx + 1}`}
                    onClick={() => onDeleteQuestion(q.id)}
                    className="p-2 border border-slate-700 rounded-lg text-red-400 hover:bg-slate-800"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
