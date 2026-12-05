import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import {
  formatAnswerDisplay,
  getQuestionTypeLabel,
  type Submission,
} from '../shared/quizLogic';

interface StudentResultViewProps {
  submission: Submission;
  onReturnHome: () => void;
}

export function StudentResultView({ submission, onReturnHome }: StudentResultViewProps) {
  const percentage =
    submission.maxScore > 0
      ? Math.round((submission.totalScore / submission.maxScore) * 100)
      : 0;

  return (
    <section className="max-w-2xl mx-auto space-y-6" data-testid="student-result">
      {/* Immediate Score Summary */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8 text-center space-y-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-400">نتيجة الاختبار المباشرة</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-50">
            {submission.studentName}
          </h1>
          <p className="text-sm text-slate-300">
            الصف: {submission.grade} <span aria-hidden="true">·</span> الشعبة: {submission.section}
          </p>
        </div>

        <div className="py-4 border-y border-slate-800 flex items-center justify-center gap-8 sm:gap-12">
          <div>
            <p className="text-xs text-slate-400 mb-1">مجموع الدرجات</p>
            <p dir="ltr" className="font-mono-num text-3xl sm:text-4xl font-bold text-sky-400">
              {submission.totalScore} / {submission.maxScore}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-1">النسبة المئوية</p>
            <p dir="ltr" className="font-mono-num text-3xl sm:text-4xl font-bold text-slate-50">
              {percentage}%
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-300">
          تم حفظ نتيجتك بنجاح وإرسالها إلى الأستاذ.
        </p>

        <div className="pt-1">
          <button
            type="button"
            onClick={onReturnHome}
            className="px-6 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-sm font-semibold rounded-lg transition-colors"
          >
            العودة للصفحة الرئيسية
          </button>
        </div>
      </div>

      {/* Detailed Answer Breakdown */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-base font-bold text-slate-50">تفاصيل الإجابات</h2>
        </div>

        <ul className="divide-y divide-slate-800">
          {submission.answers.map((ans, idx) => (
            <li key={ans.questionId} className="p-4 sm:p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-slate-400">
                    سؤال {idx + 1} · {getQuestionTypeLabel(ans.questionType)}
                  </p>
                  <p className="text-sm sm:text-base font-semibold text-slate-100">
                    {ans.questionPrompt}
                  </p>
                </div>

                <span dir="ltr" className="font-mono-num text-sm font-semibold text-slate-200 shrink-0">
                  {ans.pointsEarned} / {ans.maxPoints}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm pt-1">
                <div className="space-y-1">
                  <p className="text-slate-300">
                    <span className="text-slate-400">إجابتك: </span>
                    <span className="font-semibold text-slate-100">
                      {formatAnswerDisplay(ans.questionType, ans.studentAnswer, ans.timedOut)}
                    </span>
                  </p>
                  {!ans.isCorrect && (
                    <p className="text-slate-300">
                      <span className="text-slate-400">الإجابة الصحيحة: </span>
                      <span className="font-semibold text-emerald-400">
                        {formatAnswerDisplay(ans.questionType, ans.correctAnswer, false)}
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 font-semibold shrink-0">
                  {ans.isCorrect ? (
                    <span className="flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>صحيحة</span>
                    </span>
                  ) : ans.timedOut ? (
                    <span className="flex items-center gap-1 text-red-400">
                      <Clock className="w-4 h-4" aria-hidden="true" />
                      <span>انتهى الوقت</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-red-400">
                      <XCircle className="w-4 h-4" aria-hidden="true" />
                      <span>خاطئة</span>
                    </span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
