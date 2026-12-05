import { Fragment, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Search,
  Trash2,
} from 'lucide-react';
import {
  formatAnswerDisplay,
  getQuestionTypeLabel,
  sortSubmissions,
  type Question,
  type Submission,
  type SubmissionSortKey,
} from '../shared/quizLogic';
import { exportSubmissionsPdf } from '../utils/exportPdf';

interface TeacherResultsTabProps {
  quizTitle: string;
  submissions: Submission[];
  questions: Question[];
  onDeleteSubmission: (id: string) => Promise<void>;
  onClearAllSubmissions: () => Promise<void>;
}

export function TeacherResultsTab({
  quizTitle,
  submissions,
  questions,
  onDeleteSubmission,
  onClearAllSubmissions,
}: TeacherResultsTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SubmissionSortKey>('default');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const uniqueGrades = useMemo(
    () => Array.from(new Set(submissions.map((s) => s.grade))).sort((a, b) => a.localeCompare(b, 'ar')),
    [submissions]
  );

  const uniqueSections = useMemo(
    () => Array.from(new Set(submissions.map((s) => s.section))).sort((a, b) => a.localeCompare(b, 'ar')),
    [submissions]
  );

  const filteredAndSorted = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = submissions.filter((sub) => {
      if (gradeFilter !== 'all' && sub.grade !== gradeFilter) return false;
      if (sectionFilter !== 'all' && sub.section !== sectionFilter) return false;
      if (query && !sub.studentName.toLowerCase().includes(query)) return false;
      return true;
    });

    return sortSubmissions(filtered, sortBy);
  }, [submissions, searchQuery, gradeFilter, sectionFilter, sortBy]);

  async function handleExportPdf() {
    if (filteredAndSorted.length === 0 || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportSubmissionsPdf({
        quizTitle,
        submissions: filteredAndSorted,
        questions,
      });
    } finally {
      setExportingPdf(false);
    }
  }

  return (
    <div className="space-y-5" data-testid="teacher-results-tab">
      {/* Filters & Sort Controls */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="results-search" className="block text-xs font-semibold text-slate-300 mb-1">
              بحث باسم الطالب
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="results-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="اكتب اسم الطالب..."
                className="w-full min-h-[42px] pr-9 pl-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-grade" className="block text-xs font-semibold text-slate-300 mb-1">
              تصفية حسب الصف
            </label>
            <select
              id="filter-grade"
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">جميع الصفوف</option>
              {uniqueGrades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-section" className="block text-xs font-semibold text-slate-300 mb-1">
              تصفية حسب الشعبة
            </label>
            <select
              id="filter-section"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">جميع الشعب</option>
              {uniqueSections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sort-results" className="block text-xs font-semibold text-slate-300 mb-1">
              ترتيب النتائج
            </label>
            <select
              id="sort-results"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SubmissionSortKey)}
              className="w-full min-h-[42px] px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="default">الصف ثم الشعبة ثم الاسم</option>
              <option value="name">حسب الاسم (أ - ي)</option>
              <option value="grade">حسب الصف</option>
              <option value="section">حسب الشعبة</option>
              <option value="score_desc">الأعلى درجة</option>
              <option value="score_asc">الأقل درجة</option>
              <option value="date_desc">الأحدث تسليماً</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <p className="text-xs sm:text-sm text-slate-400 tabular-nums">
            عدد النتائج المعروضة: <strong className="text-slate-100">{filteredAndSorted.length}</strong> من{' '}
            {submissions.length}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={filteredAndSorted.length === 0 || exportingPdf}
              className="px-4 py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>{exportingPdf ? 'جاري تجهيز PDF...' : 'تصدير النتائج (PDF)'}</span>
            </button>

            {submissions.length > 0 && !confirmClearAll && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="px-3.5 py-2 bg-slate-950 border border-slate-700 hover:bg-red-950/60 hover:border-red-800 hover:text-red-300 text-slate-300 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                مسح كل النتائج
              </button>
            )}

            {confirmClearAll && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAllSubmissions();
                    setConfirmClearAll(false);
                  }}
                  className="px-3.5 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-lg"
                >
                  تأكيد المسح النهائي
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Results List / Table */}
      {filteredAndSorted.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
          لا توجد نتائج مطابقة للبحث أو التصفية الحالية.
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-950 border-b border-slate-800 text-xs font-semibold text-slate-400">
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setSortBy('name')}
                      className="hover:text-sky-400 font-semibold"
                    >
                      اسم الطالب
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setSortBy('grade')}
                      className="hover:text-sky-400 font-semibold"
                    >
                      الصف
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setSortBy('section')}
                      className="hover:text-sky-400 font-semibold"
                    >
                      الشعبة
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() =>
                        setSortBy((prev) => (prev === 'score_desc' ? 'score_asc' : 'score_desc'))
                      }
                      className="hover:text-sky-400 font-semibold"
                    >
                      مجموع الدرجات
                    </button>
                  </th>
                  <th className="py-3 px-4">النسبة</th>
                  <th className="py-3 px-4">الأجوبة</th>
                  <th className="py-3 px-4 text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-sm">
                {filteredAndSorted.map((sub) => {
                  const pct =
                    sub.maxScore > 0 ? Math.round((sub.totalScore / sub.maxScore) * 100) : 0;
                  const isExpanded = expandedId === sub.id;

                  return (
                    <Fragment key={sub.id}>
                      <tr className="hover:bg-slate-800/50">
                        <td className="py-3.5 px-4 font-semibold text-slate-100">
                          {sub.studentName}
                        </td>
                        <td className="py-3.5 px-4 text-slate-300">{sub.grade}</td>
                        <td className="py-3.5 px-4 text-slate-300">{sub.section}</td>
                        <td className="py-3.5 px-4 font-mono-num font-bold text-sky-400">
                          <span dir="ltr" className="inline-block">
                            {sub.totalScore} / {sub.maxScore}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-slate-300">{pct}%</td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : sub.id)}
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-semibold text-xs whitespace-nowrap"
                          >
                            <span>{isExpanded ? 'إخفاء الأجوبة' : `عرض الأجوبة (${sub.answers.length})`}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-left">
                          <button
                            type="button"
                            aria-label={`حذف نتيجة ${sub.studentName}`}
                            onClick={() => onDeleteSubmission(sub.id)}
                            className="p-1.5 text-slate-400 hover:text-red-400 rounded transition-colors"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-950/70">
                          <td colSpan={7} className="p-4">
                            <div className="space-y-2.5">
                              <p className="text-xs font-semibold text-slate-400">
                                تفاصيل إجابات {sub.studentName} · وقت التسليم:{' '}
                                {new Date(sub.submittedAt).toLocaleString('ar-EG')}
                              </p>
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                                {sub.answers.map((ans, idx) => (
                                  <div
                                    key={ans.questionId}
                                    className="bg-slate-900 rounded-lg p-3 text-xs space-y-1"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <p className="font-semibold text-slate-100">
                                        {idx + 1}. {ans.questionPrompt}
                                      </p>
                                      <span
                                        dir="ltr"
                                        className={`font-mono-num font-bold shrink-0 ${
                                          ans.isCorrect ? 'text-emerald-400' : 'text-red-400'
                                        }`}
                                      >
                                        {ans.pointsEarned}/{ans.maxPoints}
                                      </span>
                                    </div>
                                    <p className="text-slate-400">
                                      النوع: {getQuestionTypeLabel(ans.questionType)} · إجابة الطالب:{' '}
                                      <strong className="text-slate-100">
                                        {formatAnswerDisplay(
                                          ans.questionType,
                                          ans.studentAnswer,
                                          ans.timedOut
                                        )}
                                      </strong>
                                    </p>
                                    {!ans.isCorrect && (
                                      <p className="text-emerald-400">
                                        الصحيح:{' '}
                                        {formatAnswerDisplay(ans.questionType, ans.correctAnswer, false)}
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <ul className="md:hidden divide-y divide-slate-800">
            {filteredAndSorted.map((sub) => {
              const pct =
                sub.maxScore > 0 ? Math.round((sub.totalScore / sub.maxScore) * 100) : 0;
              const isExpanded = expandedId === sub.id;

              return (
                <li key={sub.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-100 text-base">{sub.studentName}</p>
                      <p className="text-xs text-slate-400">
                        الصف: {sub.grade} · الشعبة: {sub.section}
                      </p>
                    </div>
                    <div className="text-left shrink-0">
                      <p dir="ltr" className="font-mono-num font-bold text-sky-400 text-base">
                        {sub.totalScore} / {sub.maxScore}
                      </p>
                      <p dir="ltr" className="font-mono-num text-xs text-slate-400">{pct}%</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : sub.id)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center gap-1 text-sky-400 font-semibold text-xs py-1"
                    >
                      <span>{isExpanded ? 'إخفاء الأجوبة' : `عرض الأجوبة (${sub.answers.length})`}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label={`حذف نتيجة ${sub.studentName}`}
                      onClick={() => onDeleteSubmission(sub.id)}
                      className="inline-flex items-center gap-1 text-xs text-red-400 font-medium py-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>حذف</span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="space-y-2 pt-2 border-t border-slate-800">
                      {sub.answers.map((ans, idx) => (
                        <div
                          key={ans.questionId}
                          className="bg-slate-950 rounded-lg p-3 text-xs space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-slate-100">
                              {idx + 1}. {ans.questionPrompt}
                            </p>
                            <span
                              dir="ltr"
                              className={`font-mono-num font-bold shrink-0 ${
                                ans.isCorrect ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {ans.pointsEarned}/{ans.maxPoints}
                            </span>
                          </div>
                          <p className="text-slate-300">
                            الإجابة:{' '}
                            <strong className="text-slate-100">
                              {formatAnswerDisplay(
                                ans.questionType,
                                ans.studentAnswer,
                                ans.timedOut
                              )}
                            </strong>
                          </p>
                          {!ans.isCorrect && (
                            <p className="text-emerald-400">
                              الصحيح:{' '}
                              {formatAnswerDisplay(ans.questionType, ans.correctAnswer, false)}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
