import type {
  AnswerInput,
  PublicQuestion,
  Question,
  QuestionType,
  QuizSettings,
  Submission,
} from '../shared/quizLogic';

export interface TeacherProfile {
  id: string;
  username: string;
  teacherName: string;
  quizCode: string;
}

export interface PublicQuizPayload {
  quizCode: string;
  teacherName: string;
  settings: QuizSettings;
  totalQuestions: number;
  totalPoints: number;
  questions: PublicQuestion[];
}

export interface TeacherDashboardPayload {
  teacher: TeacherProfile;
  settings: QuizSettings;
  questions: Question[];
  submissions: Submission[];
}

export interface TeacherAuthStatus {
  defaultClaimed: boolean;
  hasAnyClaimedAccount: boolean;
  defaultUsername: string;
  teacherCount: number;
}

export interface QuestionDraftPayload {
  type: QuestionType;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  points: number;
  timeLimitSeconds: number;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'حدث خطأ غير متوقع في الاتصال بالخادم.');
  }
  return data;
}

export async function fetchPublicQuiz(quizCode?: string): Promise<PublicQuizPayload> {
  const trimmed = quizCode?.trim();
  const url = trimmed
    ? `/api/quiz/public?quiz=${encodeURIComponent(trimmed)}`
    : '/api/quiz/public';
  const res = await fetch(url);
  return parseJsonResponse<PublicQuizPayload>(res);
}

export async function checkStudentEligibility(payload: {
  studentName: string;
  grade: string;
  section: string;
  quizCode?: string;
}): Promise<{ allowed: boolean }> {
  const res = await fetch('/api/quiz/check-student', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ allowed: boolean }>(res);
}

export async function submitQuizAnswers(payload: {
  studentName: string;
  grade: string;
  section: string;
  quizCode?: string;
  answers: AnswerInput[];
}): Promise<{ submission: Submission }> {
  const res = await fetch('/api/quiz/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ submission: Submission }>(res);
}

export async function fetchTeacherAuthStatus(): Promise<TeacherAuthStatus> {
  const res = await fetch('/api/teacher/auth-status');
  return parseJsonResponse<TeacherAuthStatus>(res);
}

export async function registerTeacher(payload: {
  teacherName: string;
  username: string;
  passcode: string;
}): Promise<{ token: string; teacher: TeacherProfile }> {
  const res = await fetch('/api/teacher/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ token: string; teacher: TeacherProfile }>(res);
}

export async function setupDefaultTeacherPasscode(
  passcode: string,
  teacherName?: string
): Promise<{ token: string; teacher: TeacherProfile }> {
  const res = await fetch('/api/teacher/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode, teacherName }),
  });
  return parseJsonResponse<{ token: string; teacher: TeacherProfile }>(res);
}

export async function loginTeacher(payload: {
  identifier: string;
  passcode: string;
}): Promise<{ token: string; teacher: TeacherProfile }> {
  const res = await fetch('/api/teacher/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ token: string; teacher: TeacherProfile }>(res);
}

function authHeaders(token: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchTeacherDashboard(token: string): Promise<TeacherDashboardPayload> {
  const res = await fetch('/api/teacher/dashboard', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<TeacherDashboardPayload>(res);
}

export async function updateQuizSettings(
  token: string,
  settings: QuizSettings
): Promise<{ settings: QuizSettings }> {
  const res = await fetch('/api/teacher/settings', {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(settings),
  });
  return parseJsonResponse<{ settings: QuizSettings }>(res);
}

export async function createQuestion(
  token: string,
  payload: QuestionDraftPayload
): Promise<{ question: Question }> {
  const res = await fetch('/api/teacher/questions', {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ question: Question }>(res);
}

export async function updateQuestion(
  token: string,
  id: string,
  payload: QuestionDraftPayload
): Promise<{ question: Question }> {
  const res = await fetch(`/api/teacher/questions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ question: Question }>(res);
}

export async function deleteQuestion(
  token: string,
  id: string
): Promise<{ questions: Question[] }> {
  const res = await fetch(`/api/teacher/questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<{ questions: Question[] }>(res);
}

export async function moveQuestion(
  token: string,
  id: string,
  direction: 'up' | 'down'
): Promise<{ questions: Question[] }> {
  const res = await fetch(`/api/teacher/questions/${encodeURIComponent(id)}/move`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ direction }),
  });
  return parseJsonResponse<{ questions: Question[] }>(res);
}

export async function restoreSampleQuestions(
  token: string
): Promise<{ questions: Question[] }> {
  const res = await fetch('/api/teacher/restore-samples', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<{ questions: Question[] }>(res);
}

export async function deleteSubmission(
  token: string,
  id: string
): Promise<{ submissions: Submission[] }> {
  const res = await fetch(`/api/teacher/submissions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<{ submissions: Submission[] }>(res);
}

export async function clearAllSubmissions(
  token: string
): Promise<{ submissions: Submission[] }> {
  const res = await fetch('/api/teacher/submissions', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<{ submissions: Submission[] }>(res);
}
