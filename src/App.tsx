import { useCallback, useEffect, useState } from 'react';
import type { AnswerInput, PublicQuestion, QuizSettings, Submission } from './shared/quizLogic';
import {
  checkStudentEligibility,
  fetchPublicQuiz,
  submitQuizAnswers,
} from './utils/api';
import { Header, type AppArea } from './components/Header';
import { StudentEntryView } from './components/StudentEntryView';
import { QuizRunnerView } from './components/QuizRunnerView';
import { StudentResultView } from './components/StudentResultView';
import { TeacherAuthView } from './components/TeacherAuthView';
import { TeacherDashboardView } from './components/TeacherDashboardView';
import { AdminAuthView } from './components/AdminAuthView';
import { AdminDashboardView } from './components/AdminDashboardView';

type StudentStage = 'entry' | 'running' | 'result';

const DEFAULT_SETTINGS: QuizSettings = {
  quizTitle: 'امتحان يومي',
  quizSubtitle: 'يختفي السؤال تلقائياً فور الإجابة عليه أو عند انتهاء الوقت المحدد',
  isActive: true,
  preventDuplicateAttempts: true,
};

export default function App() {
  const [activeArea, setActiveArea] = useState<AppArea>(() => {
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    if (view === 'teacher') return 'teacher';
    if (view === 'admin') return 'admin';
    return 'student';
  });

  const [requestedQuizCode, setRequestedQuizCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('quiz') || '').trim();
  });

  // Public quiz state
  const [activeQuizCode, setActiveQuizCode] = useState('1000');
  const [teacherName, setTeacherName] = useState('الأستاذ الرئيسي');
  const [settings, setSettings] = useState<QuizSettings>(DEFAULT_SETTINGS);
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);
  const [quizLoading, setQuizLoading] = useState(true);
  const [quizError, setQuizError] = useState<string | null>(null);

  // Student quiz flow state
  const [studentStage, setStudentStage] = useState<StudentStage>('entry');
  const [activeStudent, setActiveStudent] = useState<{
    studentName: string;
    grade: string;
    section: string;
  } | null>(null);
  const [completedSubmission, setCompletedSubmission] = useState<Submission | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  // Teacher and Admin session tokens held strictly in memory (never localStorage/sessionStorage)
  const [teacherToken, setTeacherToken] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [studentSessionId, setStudentSessionId] = useState<string>('');

  const loadPublicQuiz = useCallback(
    async (codeOverride?: string) => {
      const codeToLoad = codeOverride !== undefined ? codeOverride : requestedQuizCode;
      setQuizLoading(true);
      setQuizError(null);
      try {
        const data = await fetchPublicQuiz(codeToLoad || undefined);
        setActiveQuizCode(data.quizCode);
        setTeacherName(data.teacherName);
        setSettings(data.settings);
        setQuestions(data.questions);
        setTotalQuestions(data.totalQuestions);
        setTotalPoints(data.totalPoints);
      } catch (err) {
        setQuizError(err instanceof Error ? err.message : 'تعذر تحميل الاختبار.');
      } finally {
        setQuizLoading(false);
      }
    },
    [requestedQuizCode]
  );

  useEffect(() => {
    loadPublicQuiz();
  }, [loadPublicQuiz]);

  function handleSelectQuizCode(nextCode: string) {
    const cleaned = nextCode.trim();
    setRequestedQuizCode(cleaned);
    const url = new URL(window.location.href);
    if (cleaned) {
      url.searchParams.set('quiz', cleaned);
    } else {
      url.searchParams.delete('quiz');
    }
    window.history.replaceState({}, '', url.toString());
    loadPublicQuiz(cleaned);
  }

  async function handleStartQuiz(student: {
    studentName: string;
    grade: string;
    section: string;
  }) {
    const codeForAttempt = requestedQuizCode || activeQuizCode;
    await checkStudentEligibility({ ...student, quizCode: codeForAttempt });
    const fresh = await fetchPublicQuiz(codeForAttempt);
    setActiveQuizCode(fresh.quizCode);
    setTeacherName(fresh.teacherName);
    setSettings(fresh.settings);
    setQuestions(fresh.questions);
    setTotalQuestions(fresh.totalQuestions);
    setTotalPoints(fresh.totalPoints);

    if (!fresh.settings.isActive || fresh.questions.length === 0) {
      throw new Error('الاختبار غير متاح حالياً.');
    }

    setActiveStudent(student);
    setStudentSessionId(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `stu-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    setCompletedSubmission(null);
    setSubmissionError(null);
    setStudentStage('running');
  }

  async function handleCompleteQuiz(answers: AnswerInput[]) {
    if (!activeStudent) return;
    setSubmissionError(null);
    try {
      const res = await submitQuizAnswers({
        ...activeStudent,
        quizCode: requestedQuizCode || activeQuizCode,
        sessionId: studentSessionId,
        answers,
      });
      setCompletedSubmission(res.submission);
      setStudentStage('result');
    } catch (err) {
      setSubmissionError(err instanceof Error ? err.message : 'تعذر إرسال الإجابات.');
      throw err;
    }
  }

  function handleReturnHome() {
    setStudentStage('entry');
    setActiveStudent(null);
    setCompletedSubmission(null);
    setSubmissionError(null);
    loadPublicQuiz();
  }

  const quizInProgress = activeArea === 'student' && studentStage === 'running';

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <Header
        activeArea={activeArea}
        quizInProgress={quizInProgress}
        onNavigate={(area) => {
          setActiveArea(area);
          if (area === 'student' && studentStage !== 'running') {
            loadPublicQuiz();
          }
        }}
      />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {activeArea === 'student' ? (
          <>
            {studentStage === 'entry' && (
              <StudentEntryView
                quizCode={activeQuizCode}
                teacherName={teacherName}
                settings={settings}
                totalQuestions={totalQuestions}
                totalPoints={totalPoints}
                isLoading={quizLoading}
                loadError={quizError}
                onSelectQuizCode={handleSelectQuizCode}
                onStartQuiz={handleStartQuiz}
                onRetryLoad={() => loadPublicQuiz()}
              />
            )}

            {studentStage === 'running' && activeStudent && (
              <QuizRunnerView
                student={activeStudent}
                quizCode={requestedQuizCode || activeQuizCode}
                sessionId={studentSessionId}
                questions={questions}
                onComplete={handleCompleteQuiz}
                submissionError={submissionError}
              />
            )}

            {studentStage === 'result' && completedSubmission && (
              <StudentResultView
                submission={completedSubmission}
                onReturnHome={handleReturnHome}
              />
            )}
          </>
        ) : activeArea === 'teacher' ? (
          teacherToken ? (
            <TeacherDashboardView
              token={teacherToken}
              onLogout={() => setTeacherToken(null)}
              onQuizChanged={() => loadPublicQuiz()}
              onOpenQuizForStudents={(code) => {
                setStudentStage('entry');
                setActiveStudent(null);
                setCompletedSubmission(null);
                setActiveArea('student');
                handleSelectQuizCode(code);
              }}
            />
          ) : (
            <TeacherAuthView
              onAuthenticated={(token) => setTeacherToken(token)}
              onCancel={() => setActiveArea('student')}
            />
          )
        ) : adminToken ? (
          <AdminDashboardView
            token={adminToken}
            onLogout={() => setAdminToken(null)}
            onTeachersChanged={() => loadPublicQuiz()}
          />
        ) : (
          <AdminAuthView
            onAuthenticated={(token) => setAdminToken(token)}
            onCancel={() => setActiveArea('student')}
          />
        )}
      </main>
    </div>
  );
}
