import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, Clock, KeyRound } from 'lucide-react';
import { isQuizExpired, type QuizSettings } from '../shared/quizLogic';

function formatRemainingTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

interface StudentEntryViewProps {
  quizCode: string;
  teacherName: string;
  settings: QuizSettings;
  totalQuestions: number;
  totalPoints: number;
  isLoading: boolean;
  loadError: string | null;
  onSelectQuizCode: (code: string) => void;
  onStartQuiz: (student: { studentName: string; grade: string; section: string }) => Promise<void>;
  onRetryLoad: () => void;
}

export function StudentEntryView({
  quizCode,
  teacherName,
  settings,
  totalQuestions,
  totalPoints,
  isLoading,
  loadError,
  onSelectQuizCode,
  onStartQuiz,
  onRetryLoad,
}: StudentEntryViewProps) {
  const [studentName, setStudentName] = useState('');
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [showCodeSwitcher, setShowCodeSwitcher] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!settings.isActive || !settings.examClosesAt) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [settings.isActive, settings.examClosesAt]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedName = studentName.trim();
    const trimmedGrade = grade.trim();
    const trimmedSection = section.trim();

    if (trimmedName.length < 2) {
      setFormError('يرجى كتابة اسم الطالب الكامل.');
      return;
    }
    if (!trimmedGrade) {
      setFormError('يرجى إدخال الصف الدراسي.');
      return;
    }
    if (!trimmedSection) {
      setFormError('يرجى إدخال الشعبة.');
      return;
    }

    setSubmitting(true);
    try {
      await onStartQuiz({
        studentName: trimmedName,
        grade: trimmedGrade,
        section: trimmedSection,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر بدء الاختبار.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCodeSwitchSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!trimmed) return;
    onSelectQuizCode(trimmed);
    setShowCodeSwitcher(false);
    setCodeInput('');
  }

  if (isLoading) {
    return (
      <div className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8">
        <div className="space-y-4 animate-pulse">
          <div className="h-6 bg-slate-800 rounded w-1/2" />
          <div className="h-4 bg-slate-800 rounded w-3/4" />
          <div className="h-11 bg-slate-800 rounded" />
          <div className="h-11 bg-slate-800 rounded" />
          <div className="h-12 bg-slate-800 rounded" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8 text-center space-y-4">
        <p className="text-red-400 font-medium">{loadError}</p>
        <form onSubmit={handleCodeSwitchSubmit} className="flex gap-2">
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="أدخل كود اختبار صحيح..."
            className="flex-1 min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold rounded-lg"
          >
            فتح
          </button>
        </form>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onSelectQuizCode('')}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-lg transition-colors"
          >
            الاختبار الرئيسي
          </button>
          <button
            type="button"
            onClick={onRetryLoad}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-lg transition-colors"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  const expiredByWindow = isQuizExpired(settings, nowMs);
  const remainingWindowMs =
    settings.isActive && settings.examClosesAt && !expiredByWindow
      ? Math.max(0, Date.parse(settings.examClosesAt) - nowMs)
      : null;
  const quizUnavailable = !settings.isActive || expiredByWindow || totalQuestions === 0;

  return (
    <section className="max-w-lg mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8">
      {/* Quiz Identity & Code Switcher */}
      <div className="mb-5 pb-4 border-b border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
            <span>إعداد:</span>
            <strong className="text-slate-200">{teacherName}</strong>
            <span aria-hidden="true">·</span>
            <span>كود الاختبار:</span>
            <span className="font-mono-num text-sky-400 font-semibold">{quizCode}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowCodeSwitcher((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showCodeSwitcher ? 'إخفاء' : 'تغيير كود الاختبار'}</span>
          </button>
        </div>

        {showCodeSwitcher && (
          <form onSubmit={handleCodeSwitchSubmit} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="أدخل كود الاختبار من أستاذك..."
              aria-label="كود الاختبار"
              className="flex-1 min-h-[40px] px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="submit"
              className="min-h-[40px] px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors"
            >
              فتح الاختبار
            </button>
          </form>
        )}
      </div>

      <div className="space-y-2 mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-50 leading-snug">
          {settings.quizTitle}
        </h1>
        {settings.quizSubtitle && (
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {settings.quizSubtitle}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-400 pt-1">
          <span className="tabular-nums">{totalQuestions} أسئلة</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{totalPoints} درجة</span>
          <span aria-hidden="true">·</span>
          <span>مؤقت تلقائي لكل سؤال</span>
          {remainingWindowMs !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-400 font-mono-num">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>متاح لمدة {formatRemainingTime(remainingWindowMs)}</span>
              </span>
            </>
          )}
        </div>
      </div>

      {quizUnavailable ? (
        <div
          role="status"
          className="bg-slate-950 border border-slate-800 rounded-lg p-5 text-center space-y-2"
        >
          <p className="font-semibold text-slate-100">
            {expiredByWindow
              ? 'انتهى الوقت المحدد للاختبار وتم إغلاقه تلقائياً'
              : !settings.isActive
                ? 'الاختبار متوقف حالياً من قِبل الأستاذ'
                : 'لم يتم إضافة أسئلة في هذا الاختبار بعد'}
          </p>
          <p className="text-sm text-slate-400">
            يرجى الانتظار حتى يقوم الأستاذ بإضافة الأسئلة وتفعيل الاختبار، أو الدخول من لوحة الأستاذ.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="student-name"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              اسم الطالب
            </label>
            <input
              id="student-name"
              name="studentName"
              type="text"
              required
              autoComplete="name"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="مثال: أحمد محمد علي"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="student-grade"
                className="block text-sm font-semibold text-slate-200 mb-1.5"
              >
                الصف
              </label>
              <input
                id="student-grade"
                name="grade"
                type="text"
                required
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                placeholder="مثال: السادس"
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              />
            </div>

            <div>
              <label
                htmlFor="student-section"
                className="block text-sm font-semibold text-slate-200 mb-1.5"
              >
                الشعبة
              </label>
              <input
                id="student-section"
                name="section"
                type="text"
                required
                value={section}
                onChange={(e) => setSection(e.target.value)}
                placeholder="مثال: أ"
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              />
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 bg-red-950/60 border border-red-800 text-red-300 text-sm rounded-lg px-3.5 py-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-6 py-3 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold text-base rounded-lg transition-colors flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
            >
              <span>{submitting ? 'جاري التحقق...' : 'ابدأ الاختبار'}</span>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <p className="text-xs text-slate-400 text-center pt-1 leading-relaxed">
            لا يتطلب تسجيل حساب. بعد إرسال كل إجابة أو انتهاء وقتها يختفي السؤال ولا يمكن الرجوع إليه.
          </p>
        </form>
      )}
    </section>
  );
}
