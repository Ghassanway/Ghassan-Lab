import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, LogOut } from 'lucide-react';
import type { Question, QuizSettings, Submission } from '../shared/quizLogic';
import {
  clearAllSubmissions,
  createQuestion,
  deleteQuestion,
  deleteSubmission,
  fetchTeacherDashboard,
  moveQuestion,
  restoreSampleQuestions,
  sendTeacherHeartbeat,
  updateQuestion,
  updateQuizSettings,
  type QuestionDraftPayload,
  type QuizSettingsUpdatePayload,
  type TeacherProfile,
} from '../utils/api';
import { TeacherResultsTab } from './TeacherResultsTab';
import { TeacherQuestionsTab } from './TeacherQuestionsTab';

interface TeacherDashboardViewProps {
  token: string;
  onLogout: () => void;
  onQuizChanged: () => void;
  onOpenQuizForStudents: (quizCode: string) => void;
}

export function TeacherDashboardView({
  token,
  onLogout,
  onQuizChanged,
  onOpenQuizForStudents,
}: TeacherDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<'results' | 'questions'>('results');
  const [teacher, setTeacher] = useState<TeacherProfile | null>(null);
  const [settings, setSettings] = useState<QuizSettings | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTeacherDashboard(token);
      setTeacher(data.teacher);
      setSettings(data.settings);
      setQuestions(data.questions);
      setSubmissions(data.submissions);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحميل بيانات لوحة الأستاذ.';
      if (message.includes('تسجيل الدخول')) {
        onLogout();
        return;
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      sendTeacherHeartbeat(token).catch((err) => {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('تسجيل الدخول') || msg.includes('إيقاف')) {
          onLogout();
        }
      });
    }, 45000);
    return () => window.clearInterval(interval);
  }, [token, onLogout]);

  async function handleCopyShareLink() {
    if (!teacher) return;
    const shareUrl = `${window.location.origin}/?quiz=${encodeURIComponent(teacher.quizCode)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Fallback ignored silently if clipboard permission unavailable
    }
  }

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-300">
        جاري تحميل لوحة الأستاذ...
      </div>
    );
  }

  if (error || !settings || !teacher) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-3">
        <p className="text-sm text-red-400">{error || 'تعذر تحميل البيانات.'}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold rounded-lg"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const averagePct =
    submissions.length > 0
      ? Math.round(
          submissions.reduce(
            (sum, s) => sum + (s.maxScore > 0 ? (s.totalScore / s.maxScore) * 100 : 0),
            0
          ) / submissions.length
        )
      : 0;

  return (
    <section className="space-y-6" data-testid="teacher-dashboard">
      {/* Top Overview + Share Code + Segmented Tab Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
              لوحة الأستاذ · {teacher.teacherName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              {settings.quizTitle} · {settings.isActive ? 'الاختبار مفعل' : 'الاختبار متوقف'} · اسم المستخدم:{' '}
              <span className="font-mono-num text-slate-200">{teacher.username}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-700 rounded-lg text-xs sm:text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>تسجيل خروج</span>
          </button>
        </div>

        {/* Teacher's Personal Quiz Code & Share Bar */}
        <div className="bg-slate-950 border border-slate-800 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs text-slate-400">كود اختبارك الخاص للطلاب</p>
            <p className="text-sm text-slate-200">
              أرسل الكود{' '}
              <strong
                data-testid="teacher-quiz-code"
                className="font-mono-num text-base text-sky-400 tracking-wider px-1.5 py-0.5 bg-sky-950/60 border border-sky-800/70 rounded"
              >
                {teacher.quizCode}
              </strong>{' '}
              أو انسخ الرابط المباشر ليصل طلابك إلى أسئلتك فقط.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="px-3.5 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>تم نسخ رابط الطلاب</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>نسخ رابط الاختبار</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onOpenQuizForStudents(teacher.quizCode)}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>فتح صفحة الاختبار</span>
            </button>
          </div>
        </div>

        {/* 3 Clean Tabular KPI Metrics */}
        <div className="grid grid-cols-3 gap-3 border-t border-slate-800 pt-4">
          <div>
            <p className="text-xs text-slate-400">الطلاب المشاركون</p>
            <p className="font-mono-num text-xl sm:text-2xl font-bold text-slate-50">
              {submissions.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">عدد الأسئلة</p>
            <p className="font-mono-num text-xl sm:text-2xl font-bold text-slate-50">
              {questions.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">متوسط الدرجات</p>
            <p className="font-mono-num text-xl sm:text-2xl font-bold text-sky-400">
              {averagePct}%
            </p>
          </div>
        </div>

        {/* Segmented Control */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('results')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'results'
                ? 'bg-slate-800 text-slate-50 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            نتائج الطلاب المرتبة
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('questions')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'questions'
                ? 'bg-slate-800 text-slate-50 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            إدارة الأسئلة والإعدادات
          </button>
        </div>
      </div>

      {activeTab === 'results' ? (
        <TeacherResultsTab
          quizTitle={`${settings.quizTitle} - ${teacher.teacherName}`}
          submissions={submissions}
          questions={questions}
          onDeleteSubmission={async (id) => {
            const res = await deleteSubmission(token, id);
            setSubmissions(res.submissions);
          }}
          onClearAllSubmissions={async () => {
            const res = await clearAllSubmissions(token);
            setSubmissions(res.submissions);
          }}
        />
      ) : (
        <TeacherQuestionsTab
          settings={settings}
          questions={questions}
          onSaveSettings={async (next: QuizSettingsUpdatePayload) => {
            const res = await updateQuizSettings(token, next);
            setSettings(res.settings);
            onQuizChanged();
          }}
          onCreateQuestion={async (payload: QuestionDraftPayload) => {
            const res = await createQuestion(token, payload);
            setQuestions((prev) => [...prev, res.question]);
            onQuizChanged();
          }}
          onUpdateQuestion={async (id: string, payload: QuestionDraftPayload) => {
            const res = await updateQuestion(token, id, payload);
            setQuestions((prev) => prev.map((q) => (q.id === id ? res.question : q)));
            onQuizChanged();
          }}
          onDeleteQuestion={async (id: string) => {
            const res = await deleteQuestion(token, id);
            setQuestions(res.questions);
            onQuizChanged();
          }}
          onMoveQuestion={async (id: string, dir: 'up' | 'down') => {
            const res = await moveQuestion(token, id, dir);
            setQuestions(res.questions);
            onQuizChanged();
          }}
          onRestoreSamples={async () => {
            const res = await restoreSampleQuestions(token);
            setQuestions(res.questions);
            onQuizChanged();
          }}
        />
      )}
    </section>
  );
}
