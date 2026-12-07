import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  gradeSubmission,
  type Question,
  type QuizSettings,
  type Submission,
} from '../shared/quizLogic';

export interface TeacherWorkspace {
  id: string;
  username: string;
  teacherName: string;
  quizCode: string;
  credentialHash: string | null;
  createdAt: string;
  lastActiveAt?: string;
  isDisabled?: boolean;
  settings: QuizSettings;
  questions: Question[];
  submissions: Submission[];
}

export interface QuizStoreData {
  version: 2;
  defaultTeacherId: string;
  adminCredentialHash?: string | null;
  teachers: TeacherWorkspace[];
}

interface LegacyQuizStoreData {
  settings: QuizSettings;
  questions: Question[];
  submissions: Submission[];
  teacherCredentialHash: string | null;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'quiz-store.json');

export function createDefaultQuestions(): Question[] {
  return [
    {
      id: 'q-tf-1',
      type: 'true_false',
      prompt: 'الشمس هي أقرب نجم إلى كوكب الأرض.',
      correctAnswer: 'true',
      points: 2,
      timeLimitSeconds: 20,
      order: 1,
    },
    {
      id: 'q-mc-1',
      type: 'multiple_choice',
      prompt: 'ما هو الغاز الأكثر وفرة في الغلاف الجوي للأرض؟',
      options: ['الأكسجين', 'النيتروجين', 'ثاني أكسيد الكربون', 'الهيدروجين'],
      correctAnswer: 'النيتروجين',
      points: 2,
      timeLimitSeconds: 25,
      order: 2,
    },
    {
      id: 'q-fb-1',
      type: 'fill_blank',
      prompt: 'عاصمة المملكة العربية السعودية هي ____',
      correctAnswer: 'الرياض، مدينة الرياض',
      points: 2,
      timeLimitSeconds: 30,
      order: 3,
    },
    {
      id: 'q-tf-2',
      type: 'true_false',
      prompt: 'عدد قارات العالم يساوي ست قارات فقط.',
      correctAnswer: 'false',
      points: 2,
      timeLimitSeconds: 20,
      order: 4,
    },
    {
      id: 'q-mc-2',
      type: 'multiple_choice',
      prompt: 'كم دقيقة في الساعة والنصف؟',
      options: ['60 دقيقة', '75 دقيقة', '90 دقيقة', '120 دقيقة'],
      correctAnswer: '90 دقيقة',
      points: 2,
      timeLimitSeconds: 20,
      order: 5,
    },
    {
      id: 'q-fb-2',
      type: 'fill_blank',
      prompt: 'المحيط الأكبر مساحةً على سطح الأرض هو المحيط ____',
      correctAnswer: 'الهادي، الهادئ',
      points: 2,
      timeLimitSeconds: 30,
      order: 6,
    },
  ];
}

function createInitialSeedData(): QuizStoreData {
  const questions = createDefaultQuestions();

  const sample1 = gradeSubmission(questions, [
    { questionId: 'q-tf-1', studentAnswer: 'true', timedOut: false },
    { questionId: 'q-mc-1', studentAnswer: 'النيتروجين', timedOut: false },
    { questionId: 'q-fb-1', studentAnswer: 'الرياض', timedOut: false },
    { questionId: 'q-tf-2', studentAnswer: 'false', timedOut: false },
    { questionId: 'q-mc-2', studentAnswer: '90 دقيقة', timedOut: false },
    { questionId: 'q-fb-2', studentAnswer: 'الهادي', timedOut: false },
  ]);

  const sample2 = gradeSubmission(questions, [
    { questionId: 'q-tf-1', studentAnswer: 'true', timedOut: false },
    { questionId: 'q-mc-1', studentAnswer: 'الأكسجين', timedOut: false },
    { questionId: 'q-fb-1', studentAnswer: 'الرياض', timedOut: false },
    { questionId: 'q-tf-2', studentAnswer: 'false', timedOut: false },
    { questionId: 'q-mc-2', studentAnswer: '90 دقيقة', timedOut: false },
    { questionId: 'q-fb-2', studentAnswer: '', timedOut: true },
  ]);

  const sample3 = gradeSubmission(questions, [
    { questionId: 'q-tf-1', studentAnswer: 'true', timedOut: false },
    { questionId: 'q-mc-1', studentAnswer: 'النيتروجين', timedOut: false },
    { questionId: 'q-fb-1', studentAnswer: 'الرياض', timedOut: false },
    { questionId: 'q-tf-2', studentAnswer: 'true', timedOut: false },
    { questionId: 'q-mc-2', studentAnswer: '90 دقيقة', timedOut: false },
    { questionId: 'q-fb-2', studentAnswer: 'الهادي', timedOut: false },
  ]);

  const defaultTeacherId = 'teacher-default';

  return {
    version: 2,
    defaultTeacherId,
    teachers: [
      {
        id: defaultTeacherId,
        username: 'admin',
        teacherName: 'الأستاذ الرئيسي',
        quizCode: '1000',
        credentialHash: null,
        createdAt: '2026-12-04T08:00:00.000Z',
        settings: {
          quizTitle: 'امتحان يومي',
          quizSubtitle: 'يختفي السؤال تلقائياً فور الإجابة عليه أو عند انتهاء الوقت المحدد',
          isActive: true,
          preventDuplicateAttempts: true,
        },
        questions,
        submissions: [
          {
            id: 'sub-seed-1',
            studentName: 'سارة محمود',
            grade: 'السادس',
            section: 'أ',
            submittedAt: '2026-12-04T08:15:00.000Z',
            ...sample1,
          },
          {
            id: 'sub-seed-2',
            studentName: 'عمر خالد',
            grade: 'السادس',
            section: 'ب',
            submittedAt: '2026-12-04T08:22:00.000Z',
            ...sample2,
          },
          {
            id: 'sub-seed-3',
            studentName: 'ليان إبراهيم',
            grade: 'الخامس',
            section: 'أ',
            submittedAt: '2026-12-04T08:30:00.000Z',
            ...sample3,
          },
        ],
      },
    ],
  };
}

function migrateIfLegacy(parsed: unknown): QuizStoreData {
  if (
    parsed &&
    typeof parsed === 'object' &&
    'version' in parsed &&
    (parsed as QuizStoreData).version === 2 &&
    Array.isArray((parsed as QuizStoreData).teachers)
  ) {
    return parsed as QuizStoreData;
  }

  const legacy = parsed as LegacyQuizStoreData;
  const defaultTeacherId = 'teacher-default';
  return {
    version: 2,
    defaultTeacherId,
    teachers: [
      {
        id: defaultTeacherId,
        username: 'admin',
        teacherName: 'الأستاذ الرئيسي',
        quizCode: '1000',
        credentialHash: legacy.teacherCredentialHash ?? null,
        createdAt: new Date().toISOString(),
        settings: legacy.settings ?? {
          quizTitle: 'امتحان يومي',
          quizSubtitle: 'يختفي السؤال تلقائياً فور الإجابة عليه أو عند انتهاء الوقت المحدد',
          isActive: true,
          preventDuplicateAttempts: true,
        },
        questions: Array.isArray(legacy.questions) ? legacy.questions : createDefaultQuestions(),
        submissions: Array.isArray(legacy.submissions) ? legacy.submissions : [],
      },
    ],
  };
}

export function normalizeIdentifier(input: string): string {
  return input.trim().toLowerCase();
}

export function generateUniqueQuizCode(existingTeachers: TeacherWorkspace[]): string {
  const usedCodes = new Set(existingTeachers.map((t) => normalizeIdentifier(t.quizCode)));
  for (let i = 0; i < 40; i++) {
    const code = String(crypto.randomInt(100000, 999999));
    if (!usedCodes.has(code)) {
      return code;
    }
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function findTeacherByQuizCode(
  store: QuizStoreData,
  quizCode?: string | null
): TeacherWorkspace | undefined {
  const cleaned = typeof quizCode === 'string' ? normalizeIdentifier(quizCode) : '';
  if (!cleaned) {
    return (
      store.teachers.find((t) => t.id === store.defaultTeacherId) ?? store.teachers[0]
    );
  }
  return store.teachers.find(
    (t) =>
      normalizeIdentifier(t.quizCode) === cleaned ||
      normalizeIdentifier(t.username) === cleaned
  );
}

export function findTeacherById(
  store: QuizStoreData,
  teacherId: string
): TeacherWorkspace | undefined {
  return store.teachers.find((t) => t.id === teacherId);
}

let writeChain: Promise<void> = Promise.resolve();

function ensureStoreExists(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialSeedData();
    const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(initial, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  }
}

export function readStore(): QuizStoreData {
  ensureStoreExists();
  const raw = fs.readFileSync(STORE_PATH, 'utf-8');
  const parsed = JSON.parse(raw);
  const migrated = migrateIfLegacy(parsed);
  if (!(parsed && typeof parsed === 'object' && 'version' in parsed && parsed.version === 2)) {
    const tmpPath = `${STORE_PATH}.${process.pid}.migrate.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(migrated, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  }
  return migrated;
}

export async function updateStore<T>(
  mutator: (data: QuizStoreData) => T | Promise<T>
): Promise<T> {
  let result!: T;
  const task = writeChain.then(async () => {
    const current = readStore();
    result = await mutator(current);
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(current, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  });

  writeChain = task.catch(() => undefined);
  await task;
  return result;
}
