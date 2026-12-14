export type QuestionType = 'true_false' | 'fill_blank' | 'multiple_choice';

export interface Question {
  id: string;
  type: QuestionType;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  points: number;
  timeLimitSeconds: number;
  order: number;
}

export type PublicQuestion = Omit<Question, 'correctAnswer'>;

export interface QuizSettings {
  quizTitle: string;
  quizSubtitle: string;
  isActive: boolean;
  preventDuplicateAttempts: boolean;
  examDurationMinutes?: number | null;
  examClosesAt?: string | null;
}

export function isQuizExpired(settings: QuizSettings, now = Date.now()): boolean {
  if (!settings.examClosesAt) return false;
  const closesAtMs = Date.parse(settings.examClosesAt);
  if (!Number.isFinite(closesAtMs)) return false;
  return closesAtMs <= now;
}

export function isQuizEffectivelyActive(settings: QuizSettings, now = Date.now()): boolean {
  return Boolean(settings.isActive) && !isQuizExpired(settings, now);
}

export interface AnswerInput {
  questionId: string;
  studentAnswer: string;
  timedOut: boolean;
}

export interface GradedAnswer {
  questionId: string;
  questionType: QuestionType;
  questionPrompt: string;
  studentAnswer: string;
  correctAnswer: string;
  timedOut: boolean;
  isCorrect: boolean;
  pointsEarned: number;
  maxPoints: number;
}

export interface Submission {
  id: string;
  studentName: string;
  grade: string;
  section: string;
  submittedAt: string;
  totalScore: number;
  maxScore: number;
  answers: GradedAnswer[];
}

export type SubmissionSortKey =
  | 'default'
  | 'name'
  | 'grade'
  | 'section'
  | 'score_desc'
  | 'score_asc'
  | 'date_desc';

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeArabicText(input: string): string {
  if (!input) return '';
  let text = input.trim();

  // Convert Arabic-Indic digits to standard ASCII digits
  text = text.replace(/[٠-٩]/g, (ch) => String(ARABIC_INDIC_DIGITS.indexOf(ch)));

  // Remove Arabic diacritics (tashkeel) and tatweel
  text = text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');

  // Normalize Alef variants, Alef Maksura, and Teh Marbuta
  text = text
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');

  // Collapse whitespace and lowercase Latin text
  text = text.replace(/\s+/g, ' ').trim().toLowerCase();
  return text;
}

export function normalizeTrueFalseValue(value: string): 'true' | 'false' | '' {
  const normalized = normalizeArabicText(value);
  if (normalized === 'true' || normalized === 'صح' || normalized === 'صحيح') {
    return 'true';
  }
  if (normalized === 'false' || normalized === 'خطا') {
    return 'false';
  }
  return '';
}

export function isAnswerCorrect(
  question: Question,
  studentAnswer: string,
  timedOut: boolean
): boolean {
  if (timedOut) return false;
  const raw = (studentAnswer ?? '').trim();
  if (!raw) return false;

  if (question.type === 'true_false') {
    const expected = normalizeTrueFalseValue(question.correctAnswer);
    const actual = normalizeTrueFalseValue(raw);
    return expected !== '' && expected === actual;
  }

  if (question.type === 'multiple_choice') {
    return normalizeArabicText(raw) === normalizeArabicText(question.correctAnswer);
  }

  // fill_blank: allow multiple accepted answers separated by comma, Arabic comma, or pipe
  const acceptedVariants = question.correctAnswer
    .split(/[,،|]/)
    .map((item) => normalizeArabicText(item))
    .filter(Boolean);

  const normalizedStudent = normalizeArabicText(raw);
  if (!normalizedStudent) return false;
  return acceptedVariants.includes(normalizedStudent);
}

export function gradeSubmission(
  questions: Question[],
  answerInputs: AnswerInput[]
): { answers: GradedAnswer[]; totalScore: number; maxScore: number } {
  const orderedQuestions = [...questions].sort((a, b) => a.order - b.order);
  const answerMap = new Map<string, AnswerInput>();
  for (const item of answerInputs) {
    if (item && typeof item.questionId === 'string') {
      answerMap.set(item.questionId, item);
    }
  }

  let totalScore = 0;
  let maxScore = 0;

  const answers: GradedAnswer[] = orderedQuestions.map((q) => {
    const input = answerMap.get(q.id);
    const timedOut = input ? Boolean(input.timedOut) : true;
    const studentAnswer = input && !timedOut ? String(input.studentAnswer ?? '').trim() : '';
    const correct = isAnswerCorrect(q, studentAnswer, timedOut);
    const pointsEarned = correct ? q.points : 0;

    totalScore += pointsEarned;
    maxScore += q.points;

    return {
      questionId: q.id,
      questionType: q.type,
      questionPrompt: q.prompt,
      studentAnswer,
      correctAnswer: q.correctAnswer,
      timedOut,
      isCorrect: correct,
      pointsEarned,
      maxPoints: q.points,
    };
  });

  return { answers, totalScore, maxScore };
}

export function stripCorrectAnswers(questions: Question[]): PublicQuestion[] {
  return [...questions]
    .sort((a, b) => a.order - b.order)
    .map(({ correctAnswer: _hidden, ...rest }) => rest);
}

export function sortSubmissions(
  submissions: Submission[],
  sortBy: SubmissionSortKey = 'default'
): Submission[] {
  const list = [...submissions];
  const cmp = (a: string, b: string) => a.localeCompare(b, 'ar', { numeric: true });

  list.sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return cmp(a.studentName, b.studentName) || cmp(a.grade, b.grade) || cmp(a.section, b.section);
      case 'grade':
        return cmp(a.grade, b.grade) || cmp(a.section, b.section) || cmp(a.studentName, b.studentName);
      case 'section':
        return cmp(a.section, b.section) || cmp(a.grade, b.grade) || cmp(a.studentName, b.studentName);
      case 'score_desc':
        return b.totalScore - a.totalScore || cmp(a.studentName, b.studentName);
      case 'score_asc':
        return a.totalScore - b.totalScore || cmp(a.studentName, b.studentName);
      case 'date_desc':
        return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
      case 'default':
      default:
        // Default teacher view: Grade -> Section -> Name
        return cmp(a.grade, b.grade) || cmp(a.section, b.section) || cmp(a.studentName, b.studentName);
    }
  });

  return list;
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getQuestionTypeLabel(type: QuestionType): string {
  switch (type) {
    case 'true_false':
      return 'صح وخطأ';
    case 'fill_blank':
      return 'املأ الفراغ';
    case 'multiple_choice':
      return 'اختيار من متعدد';
  }
}

export function formatAnswerDisplay(
  type: QuestionType,
  answer: string,
  timedOut?: boolean
): string {
  if (timedOut) return 'انتهى الوقت';
  const trimmed = (answer ?? '').trim();
  if (!trimmed) return 'لم يُجب';
  if (type === 'true_false') {
    const tf = normalizeTrueFalseValue(trimmed);
    if (tf === 'true') return 'صح';
    if (tf === 'false') return 'خطأ';
  }
  return trimmed;
}
