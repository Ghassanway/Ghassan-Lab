import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  gradeSubmission,
  normalizeArabicText,
  normalizeNumericValue,
  normalizeTrueFalseValue,
  parseJsonStringArray,
  parseMatchingPairs,
  shuffleItems,
  stripCorrectAnswers,
  type AnswerInput,
  type Question,
  type QuestionType,
  type QuizSettings,
} from './src/shared/quizLogic';
import {
  createTeacherSessionToken,
  getEnvTeacherPasscode,
  hashPasscode,
  requireTeacherAuth,
  verifyPasscodeHash,
  verifyPlainPasscode,
  type AuthenticatedRequest,
} from './src/server/auth';
import {
  createDefaultQuestions,
  findTeacherById,
  findTeacherByQuizCode,
  generateUniqueQuizCode,
  normalizeIdentifier,
  readStore,
  updateStore,
  type TeacherWorkspace,
} from './src/server/store';

// Inlined Admin Auth, Exam Window & Live Activity Tracking so server.ts stays self-contained
function isQuizExpired(settings: QuizSettings, now = Date.now()): boolean {
  const closesAt = (settings as QuizSettings & { examClosesAt?: string | null }).examClosesAt;
  if (!closesAt) return false;
  const closesAtMs = Date.parse(closesAt);
  if (!Number.isFinite(closesAtMs)) return false;
  return closesAtMs <= now;
}

function isQuizEffectivelyActive(settings: QuizSettings, now = Date.now()): boolean {
  return Boolean(settings.isActive) && !isQuizExpired(settings, now);
}

const ADMIN_SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const STUDENT_ACTIVE_WINDOW_MS = 3 * 60 * 1000;
const TEACHER_ACTIVE_WINDOW_MS = 5 * 60 * 1000;

interface ActiveStudentEntry {
  sessionId: string;
  teacherId: string;
  quizCode: string;
  studentName: string;
  grade: string;
  section: string;
  startedAt: number;
  lastSeenAt: number;
}

const activeStudents = new Map<string, ActiveStudentEntry>();
const activeTeachers = new Map<string, { teacherId: string; lastSeenAt: number }>();

function pruneStaleActivity(now = Date.now()): void {
  for (const [sessionId, entry] of activeStudents.entries()) {
    if (now - entry.lastSeenAt > STUDENT_ACTIVE_WINDOW_MS) {
      activeStudents.delete(sessionId);
    }
  }
  for (const [teacherId, entry] of activeTeachers.entries()) {
    if (now - entry.lastSeenAt > TEACHER_ACTIVE_WINDOW_MS) {
      activeTeachers.delete(teacherId);
    }
  }
}

function touchStudentActivity(
  input: Omit<ActiveStudentEntry, 'startedAt' | 'lastSeenAt'>,
  now = Date.now()
): void {
  pruneStaleActivity(now);
  const existing = activeStudents.get(input.sessionId);
  activeStudents.set(input.sessionId, {
    ...input,
    startedAt: existing?.startedAt ?? now,
    lastSeenAt: now,
  });
}

function clearStudentActivity(sessionId?: string | null): void {
  if (!sessionId) return;
  activeStudents.delete(sessionId);
}

function touchTeacherActivity(teacherId: string, now = Date.now()): void {
  pruneStaleActivity(now);
  activeTeachers.set(teacherId, { teacherId, lastSeenAt: now });
}

function removeTeacherActivity(teacherId: string): void {
  activeTeachers.delete(teacherId);
  for (const [sessionId, entry] of activeStudents.entries()) {
    if (entry.teacherId === teacherId) {
      activeStudents.delete(sessionId);
    }
  }
}

function getActiveStudentsSnapshot(now = Date.now()): ActiveStudentEntry[] {
  pruneStaleActivity(now);
  return Array.from(activeStudents.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

function getActiveTeacherLastSeenMap(now = Date.now()): Map<string, number> {
  pruneStaleActivity(now);
  const map = new Map<string, number>();
  for (const [teacherId, entry] of activeTeachers.entries()) {
    map.set(teacherId, entry.lastSeenAt);
  }
  return map;
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

function createAdminSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      exp: Date.now() + ADMIN_TOKEN_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifyAdminSessionToken(authHeader?: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const bufA = Buffer.from(sigB64);
  const bufB = Buffer.from(expectedSig);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8')
    ) as { role?: string; exp?: number };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!verifyAdminSessionToken(req.headers.authorization)) {
    res.status(401).json({ error: 'يجب تسجيل الدخول بحساب المشرف العام للمتابعة.' });
    return;
  }
  next();
}

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_TYPES: QuestionType[] = [
  'true_false',
  'fill_blank',
  'multiple_choice',
  'multiple_select',
  'matching',
  'ordering',
  'numeric',
];

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function toTeacherProfile(teacher: TeacherWorkspace) {
  return {
    id: teacher.id,
    username: teacher.username,
    teacherName: teacher.teacherName,
    quizCode: teacher.quizCode,
  };
}

function validateUsername(raw: string): string | null {
  const normalized = normalizeIdentifier(raw);
  if (normalized.length < 3 || normalized.length > 32) {
    return 'يجب أن يكون اسم المستخدم بين 3 و 32 حرفاً.';
  }
  if (/\s/.test(normalized)) {
    return 'لا يجب أن يحتوي اسم المستخدم على مسافات.';
  }
  if (!/^[\p{L}\p{N}_.-]+$/u.test(normalized)) {
    return 'يمكن استخدام الحروف والأرقام والرموز (_ . -) فقط في اسم المستخدم.';
  }
  return null;
}

function validateQuestionPayload(body: Record<string, unknown>): {
  error?: string;
  question?: Omit<Question, 'id' | 'order'>;
} {
  const type = body.type as QuestionType;
  if (!ALLOWED_TYPES.includes(type)) {
    return { error: 'نوع السؤال غير صالح.' };
  }

  const prompt = sanitizeString(body.prompt, 400);
  if (prompt.length < 3) {
    return { error: 'يرجى كتابة نص السؤال (3 أحرف على الأقل).' };
  }

  const pointsRaw = Number(body.points);
  const points = Number.isFinite(pointsRaw) ? Math.round(pointsRaw) : 1;
  if (points < 1 || points > 100) {
    return { error: 'يجب أن تكون درجة السؤال بين 1 و 100.' };
  }

  const timeRaw = Number(body.timeLimitSeconds);
  const timeLimitSeconds = Number.isFinite(timeRaw) ? Math.round(timeRaw) : 25;
  if (timeLimitSeconds < 5 || timeLimitSeconds > 600) {
    return { error: 'يجب أن يكون وقت السؤال بين 5 و 600 ثانية.' };
  }

  if (type === 'true_false') {
    const tf = normalizeTrueFalseValue(String(body.correctAnswer ?? ''));
    if (!tf) {
      return { error: 'يرجى تحديد الإجابة الصحيحة (صح أو خطأ).' };
    }
    return {
      question: {
        type,
        prompt,
        correctAnswer: tf,
        points,
        timeLimitSeconds,
      },
    };
  }

  if (type === 'multiple_choice') {
    const rawOptions = Array.isArray(body.options) ? body.options : [];
    const options = rawOptions
      .map((opt) => sanitizeString(opt, 180))
      .filter(Boolean);

    if (options.length < 2 || options.length > 6) {
      return { error: 'يجب توفير اختيارين على الأقل وبحد أقصى 6 اختيارات.' };
    }

    const unique = Array.from(new Set(options));
    if (unique.length !== options.length) {
      return { error: 'يرجى عدم تكرار نفس الاختيار.' };
    }

    const correctAnswer = sanitizeString(body.correctAnswer, 180);
    if (!options.includes(correctAnswer)) {
      return { error: 'يرجى تحديد الاختيار الصحيح من ضمن الاختيارات.' };
    }

    return {
      question: {
        type,
        prompt,
        options,
        correctAnswer,
        points,
        timeLimitSeconds,
      },
    };
  }

  if (type === 'multiple_select') {
    const rawOptions = Array.isArray(body.options) ? body.options : [];
    const options = rawOptions
      .map((opt) => sanitizeString(opt, 180))
      .filter(Boolean);

    if (options.length < 2 || options.length > 6) {
      return { error: 'يجب توفير اختيارين على الأقل وبحد أقصى 6 اختيارات.' };
    }

    if (new Set(options).size !== options.length) {
      return { error: 'يرجى عدم تكرار نفس الاختيار.' };
    }

    const selected = parseJsonStringArray(String(body.correctAnswer ?? '')).filter((item) =>
      options.includes(item)
    );
    const uniqueSelected = Array.from(new Set(selected));
    if (uniqueSelected.length === 0) {
      return { error: 'يرجى تحديد إجابة صحيحة واحدة على الأقل.' };
    }

    return {
      question: {
        type,
        prompt,
        options,
        correctAnswer: JSON.stringify(uniqueSelected),
        points,
        timeLimitSeconds,
      },
    };
  }

  if (type === 'matching') {
    const pairs = parseMatchingPairs(String(body.correctAnswer ?? ''))
      .map((p) => ({
        left: sanitizeString(p.left, 150),
        right: sanitizeString(p.right, 150),
      }))
      .filter((p) => p.left && p.right);

    if (pairs.length < 2 || pairs.length > 6) {
      return { error: 'يجب إضافة صفين على الأقل وبحد أقصى 6 صفوف للتوصيل.' };
    }

    if (
      new Set(pairs.map((p) => p.left)).size !== pairs.length ||
      new Set(pairs.map((p) => p.right)).size !== pairs.length
    ) {
      return { error: 'يرجى عدم تكرار العناصر في عمود المطابقة.' };
    }

    return {
      question: {
        type,
        prompt,
        options: pairs.map((p) => p.left),
        correctAnswer: JSON.stringify(pairs),
        points,
        timeLimitSeconds,
      },
    };
  }

  if (type === 'ordering') {
    const items = parseJsonStringArray(String(body.correctAnswer ?? ''))
      .map((item) => sanitizeString(item, 180))
      .filter(Boolean);

    if (items.length < 2 || items.length > 6) {
      return { error: 'يجب إدخال عنصرين على الأقل وبحد أقصى 6 عناصر للترتيب.' };
    }

    if (new Set(items).size !== items.length) {
      return { error: 'يرجى عدم تكرار نفس العنصر في الترتيب.' };
    }

    return {
      question: {
        type,
        prompt,
        options: shuffleItems(items, true),
        correctAnswer: JSON.stringify(items),
        points,
        timeLimitSeconds,
      },
    };
  }

  if (type === 'numeric') {
    const normalized = normalizeNumericValue(String(body.correctAnswer ?? ''));
    if (!normalized) {
      return { error: 'يرجى إدخال قيمة رقمية صحيحة (مثال: 60 أو 3.5).' };
    }
    return {
      question: {
        type,
        prompt,
        correctAnswer: normalized,
        points,
        timeLimitSeconds,
      },
    };
  }

  const correctAnswer = sanitizeString(body.correctAnswer, 250);
  if (!correctAnswer) {
    return { error: 'يرجى كتابة الإجابة الصحيحة للفراغ.' };
  }

  return {
    question: {
      type,
      prompt,
      correctAnswer,
      points,
      timeLimitSeconds,
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public quiz lookup by quizCode or username (falls back to default workspace when omitted)
  app.get('/api/quiz/public', (req, res) => {
    const requestedCode = sanitizeString(req.query.quiz, 40);
    const store = readStore();
    const teacher = findTeacherByQuizCode(store, requestedCode || null);

    if (!teacher) {
      res.status(404).json({
        error: 'لم يتم العثور على اختبار بهذا الكود. تأكد من كود الاختبار مع أستاذك.',
      });
      return;
    }

    if (teacher.isDisabled) {
      res.status(403).json({
        error: 'تم إيقاف اختبارات هذا الأستاذ من قبل إدارة الموقع.',
      });
      return;
    }

    if ((teacher as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval) {
      res.status(403).json({
        error: 'حساب هذا الأستاذ بانتظار موافقة إدارة الموقع.',
      });
      return;
    }

    const sorted = [...teacher.questions].sort((a, b) => a.order - b.order);
    const totalPoints = sorted.reduce((sum, q) => sum + q.points, 0);
    const expired = isQuizExpired(teacher.settings);
    const effectiveSettings = expired
      ? { ...teacher.settings, isActive: false, examClosesAt: null }
      : teacher.settings;

    res.json({
      quizCode: teacher.quizCode,
      teacherName: teacher.teacherName,
      settings: effectiveSettings,
      totalQuestions: sorted.length,
      totalPoints,
      questions: effectiveSettings.isActive ? stripCorrectAnswers(sorted) : [],
    });
  });

  // Validate student fields and duplicate attempt check within target teacher's quiz
  app.post('/api/quiz/check-student', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const studentName = sanitizeString(body.studentName, 80);
    const grade = sanitizeString(body.grade, 40);
    const section = sanitizeString(body.section, 40);
    const quizCode = sanitizeString(body.quizCode, 40);

    if (studentName.length < 2 || !grade || !section) {
      res.status(400).json({
        allowed: false,
        error: 'يرجى إدخال اسم الطالب والصف والشعبة للمتابعة.',
      });
      return;
    }

    const store = readStore();
    const teacher = findTeacherByQuizCode(store, quizCode || null);
    if (!teacher) {
      res.status(404).json({
        allowed: false,
        error: 'لم يتم العثور على الاختبار المطلوب.',
      });
      return;
    }

    if (teacher.isDisabled) {
      res.status(403).json({
        allowed: false,
        error: 'تم إيقاف اختبارات هذا الأستاذ من قبل إدارة الموقع.',
      });
      return;
    }

    if ((teacher as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval) {
      res.status(403).json({
        allowed: false,
        error: 'حساب هذا الأستاذ بانتظار موافقة إدارة الموقع.',
      });
      return;
    }

    if (isQuizExpired(teacher.settings)) {
      res.status(403).json({
        allowed: false,
        error: 'انتهى الوقت المحدد للاختبار وتم إغلاقه تلقائياً.',
      });
      return;
    }

    if (!teacher.settings.isActive) {
      res.status(403).json({
        allowed: false,
        error: 'الاختبار متوقف حالياً من قِبل الأستاذ.',
      });
      return;
    }

    if (teacher.questions.length === 0) {
      res.status(400).json({
        allowed: false,
        error: 'لا توجد أسئلة مضافة في هذا الاختبار حالياً.',
      });
      return;
    }

    if (teacher.settings.preventDuplicateAttempts) {
      const targetKey = `${normalizeArabicText(studentName)}|${normalizeArabicText(grade)}|${normalizeArabicText(section)}`;
      const alreadySubmitted = teacher.submissions.some(
        (sub) =>
          `${normalizeArabicText(sub.studentName)}|${normalizeArabicText(sub.grade)}|${normalizeArabicText(sub.section)}` ===
          targetKey
      );

      if (alreadySubmitted) {
        res.status(409).json({
          allowed: false,
          error: 'تم تقديم الاختبار مسبقاً بهذا الاسم والصف والشعبة.',
        });
        return;
      }
    }

    res.json({ allowed: true });
  });

  // Track active student quiz sessions
  app.post('/api/quiz/heartbeat', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sessionId = sanitizeString(body.sessionId, 80);
    const quizCode = sanitizeString(body.quizCode, 40);
    const studentName = sanitizeString(body.studentName, 80);
    const grade = sanitizeString(body.grade, 40);
    const section = sanitizeString(body.section, 40);

    if (!sessionId || studentName.length < 2) {
      res.status(400).json({ ok: false });
      return;
    }

    const store = readStore();
    const teacher = findTeacherByQuizCode(store, quizCode || null);
    if (
      !teacher ||
      teacher.isDisabled ||
      (teacher as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval ||
      !isQuizEffectivelyActive(teacher.settings)
    ) {
      res.status(403).json({ ok: false });
      return;
    }

    touchStudentActivity({
      sessionId,
      teacherId: teacher.id,
      quizCode: teacher.quizCode,
      studentName,
      grade,
      section,
    });
    res.json({ ok: true });
  });

  // Grade student submission strictly against target teacher's quiz
  app.post('/api/quiz/submit', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const studentName = sanitizeString(body.studentName, 80);
    const grade = sanitizeString(body.grade, 40);
    const section = sanitizeString(body.section, 40);
    const quizCode = sanitizeString(body.quizCode, 40);
    const sessionId = sanitizeString(body.sessionId, 80);
    const rawAnswers = Array.isArray(body.answers) ? body.answers : [];

    if (studentName.length < 2 || !grade || !section) {
      res.status(400).json({ error: 'بيانات الطالب غير مكتملة.' });
      return;
    }

    const answers: AnswerInput[] = rawAnswers.map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      return {
        questionId: sanitizeString(entry.questionId, 80),
        studentAnswer: sanitizeString(entry.studentAnswer, 2000),
        timedOut: Boolean(entry.timedOut),
      };
    });

    try {
      const submission = await updateStore((store) => {
        const teacher = findTeacherByQuizCode(store, quizCode || null);
        if (!teacher) {
          throw new Error('QUIZ_NOT_FOUND');
        }
        if (teacher.isDisabled) {
          throw new Error('TEACHER_DISABLED');
        }
        if ((teacher as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval) {
          throw new Error('TEACHER_PENDING');
        }
        if (isQuizExpired(teacher.settings)) {
          teacher.settings.isActive = false;
          teacher.settings.examClosesAt = null;
          throw new Error('QUIZ_EXPIRED');
        }
        if (!teacher.settings.isActive) {
          throw new Error('QUIZ_INACTIVE');
        }
        if (teacher.questions.length === 0) {
          throw new Error('NO_QUESTIONS');
        }
        if (teacher.settings.preventDuplicateAttempts) {
          const targetKey = `${normalizeArabicText(studentName)}|${normalizeArabicText(grade)}|${normalizeArabicText(section)}`;
          const duplicate = teacher.submissions.some(
            (sub) =>
              `${normalizeArabicText(sub.studentName)}|${normalizeArabicText(sub.grade)}|${normalizeArabicText(sub.section)}` ===
              targetKey
          );
          if (duplicate) {
            throw new Error('DUPLICATE_ATTEMPT');
          }
        }

        const graded = gradeSubmission(teacher.questions, answers);
        const created = {
          id: `sub-${crypto.randomUUID()}`,
          studentName,
          grade,
          section,
          submittedAt: new Date().toISOString(),
          ...graded,
        };

        teacher.submissions.push(created);
        return created;
      });

      clearStudentActivity(sessionId);
      res.status(201).json({ submission });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'QUIZ_NOT_FOUND') {
        res.status(404).json({ error: 'لم يتم العثور على الاختبار المطلوب.' });
        return;
      }
      if (code === 'TEACHER_DISABLED') {
        res.status(403).json({ error: 'تم إيقاف اختبارات هذا الأستاذ من قبل إدارة الموقع.' });
        return;
      }
      if (code === 'TEACHER_PENDING') {
        res.status(403).json({ error: 'حساب هذا الأستاذ بانتظار موافقة إدارة الموقع.' });
        return;
      }
      if (code === 'QUIZ_EXPIRED') {
        res.status(403).json({ error: 'انتهى الوقت المحدد للاختبار وتم إغلاقه تلقائياً.' });
        return;
      }
      if (code === 'QUIZ_INACTIVE') {
        res.status(403).json({ error: 'الاختبار متوقف حالياً من قِبل الأستاذ.' });
        return;
      }
      if (code === 'NO_QUESTIONS') {
        res.status(400).json({ error: 'لا توجد أسئلة متاحة للتصحيح.' });
        return;
      }
      if (code === 'DUPLICATE_ATTEMPT') {
        res.status(409).json({ error: 'تم تسجيل نتيجة لهذا الطالب مسبقاً.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حفظ النتيجة، يرجى المحاولة مرة أخرى.' });
    }
  });

  // Teacher auth status
  app.get('/api/teacher/auth-status', (_req, res) => {
    const store = readStore();
    const defaultTeacher = findTeacherById(store, store.defaultTeacherId);
    const hasEnvDefault = Boolean(getEnvTeacherPasscode());
    const defaultClaimed = Boolean(defaultTeacher?.credentialHash || hasEnvDefault);
    const hasAnyClaimedAccount = store.teachers.some((t) => Boolean(t.credentialHash)) || hasEnvDefault;

    res.json({
      defaultClaimed,
      hasAnyClaimedAccount,
      defaultUsername: defaultTeacher?.username ?? 'admin',
      teacherCount: store.teachers.length,
    });
  });

  // Register a brand-new independent teacher workspace
  app.post('/api/teacher/register', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const teacherName = sanitizeString(body.teacherName, 60);
    const usernameInput = sanitizeString(body.username, 32);
    const passcode = sanitizeString(body.passcode, 64);

    if (teacherName.length < 2) {
      res.status(400).json({ error: 'يرجى كتابة اسم الأستاذ (حرفين على الأقل).' });
      return;
    }

    const usernameError = validateUsername(usernameInput);
    if (usernameError) {
      res.status(400).json({ error: usernameError });
      return;
    }

    if (passcode.length < 4) {
      res.status(400).json({ error: 'يجب أن يتكون الرمز السري من 4 أحرف أو أرقام على الأقل.' });
      return;
    }

    const normalizedUsername = normalizeIdentifier(usernameInput);

    try {
      const created = await updateStore((store) => {
        const conflict = store.teachers.some(
          (t) =>
            normalizeIdentifier(t.username) === normalizedUsername ||
            normalizeIdentifier(t.quizCode) === normalizedUsername
        );
        if (conflict) {
          throw new Error('USERNAME_TAKEN');
        }

        const quizCode = generateUniqueQuizCode(store.teachers);
        const nowIso = new Date().toISOString();
        const teacher: TeacherWorkspace = {
          id: `teacher-${crypto.randomUUID()}`,
          username: normalizedUsername,
          teacherName,
          quizCode,
          credentialHash: hashPasscode(passcode),
          createdAt: nowIso,
          lastActiveAt: nowIso,
          isDisabled: false,
          isPendingApproval: true,
          settings: {
            quizTitle: 'امتحان يومي',
            quizSubtitle: 'يختفي السؤال تلقائياً فور الإجابة عليه أو عند انتهاء الوقت المحدد',
            isActive: true,
            preventDuplicateAttempts: true,
          },
          questions: [],
          submissions: [],
        };

        store.teachers.push(teacher);
        return teacher;
      });

      res.status(201).json({
        pendingApproval: true,
        message:
          'تم إنشاء حسابك بنجاح وهو بانتظار موافقة المشرف العام للموقع قبل أن تتمكن من الدخول وإنشاء الأسئلة.',
        teacher: toTeacherProfile(created),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        res.status(409).json({ error: 'اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر.' });
        return;
      }
      res.status(500).json({ error: 'تعذر إنشاء حساب الأستاذ، يرجى المحاولة مرة أخرى.' });
    }
  });

  // First-run setup for default workspace (when unclaimed and no env passcode)
  app.post('/api/teacher/setup', async (req, res) => {
    const envPasscode = getEnvTeacherPasscode();
    if (envPasscode) {
      res.status(409).json({ error: 'رمز الأستاذ مضبوط مسبقاً في إعدادات الخادم.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const passcode = sanitizeString(body.passcode, 64);
    const teacherName = sanitizeString(body.teacherName, 60);

    if (passcode.length < 4) {
      res.status(400).json({ error: 'يجب أن يتكون رمز الأستاذ من 4 أحرف أو أرقام على الأقل.' });
      return;
    }

    try {
      const teacher = await updateStore((store) => {
        const defaultTeacher = findTeacherById(store, store.defaultTeacherId);
        if (!defaultTeacher) {
          throw new Error('NOT_FOUND');
        }
        if (defaultTeacher.isDisabled) {
          throw new Error('TEACHER_DISABLED');
        }
        if (defaultTeacher.credentialHash) {
          throw new Error('ALREADY_CLAIMED');
        }
        defaultTeacher.credentialHash = hashPasscode(passcode);
        defaultTeacher.lastActiveAt = new Date().toISOString();
        if (teacherName.length >= 2) {
          defaultTeacher.teacherName = teacherName;
        }
        return defaultTeacher;
      });

      touchTeacherActivity(teacher.id);
      res.status(201).json({
        token: createTeacherSessionToken(teacher.id),
        teacher: toTeacherProfile(teacher),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'TEACHER_DISABLED') {
        res.status(403).json({ error: 'تم إيقاف هذا الحساب من قبل إدارة الموقع.' });
        return;
      }
      if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
        res.status(409).json({ error: 'تم إعداد رمز الأستاذ الرئيسي مسبقاً.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حفظ رمز الأستاذ.' });
    }
  });

  // Teacher login by username or quizCode + passcode
  app.post('/api/teacher/login', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const identifier = normalizeIdentifier(sanitizeString(body.identifier, 40));
    const passcode = sanitizeString(body.passcode, 64);

    if (!identifier || !passcode) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم (أو كود الاختبار) والرمز السري.' });
      return;
    }

    const store = readStore();
    const teacher = store.teachers.find(
      (t) =>
        normalizeIdentifier(t.username) === identifier ||
        normalizeIdentifier(t.quizCode) === identifier
    );

    if (!teacher) {
      res.status(401).json({ error: 'اسم المستخدم أو الرمز السري غير صحيح.' });
      return;
    }

    if (teacher.isDisabled) {
      res.status(403).json({ error: 'تم إيقاف هذا الحساب من قبل إدارة الموقع.' });
      return;
    }

    if ((teacher as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval) {
      res.status(403).json({
        error: 'حسابك بانتظار موافقة المشرف العام للموقع. يرجى المحاولة بعد تفعيل حسابك.',
      });
      return;
    }

    const envPasscode = getEnvTeacherPasscode();
    if (envPasscode && teacher.id === store.defaultTeacherId) {
      if (!verifyPlainPasscode(passcode, envPasscode)) {
        res.status(401).json({ error: 'اسم المستخدم أو الرمز السري غير صحيح.' });
        return;
      }
    } else {
      if (!teacher.credentialHash) {
        res.status(400).json({ error: 'يرجى إعداد رمز الدخول لهذا الحساب أولاً.' });
        return;
      }

      if (!verifyPasscodeHash(passcode, teacher.credentialHash)) {
        res.status(401).json({ error: 'اسم المستخدم أو الرمز السري غير صحيح.' });
        return;
      }
    }

    await updateStore((latest) => {
      const target = findTeacherById(latest, teacher.id);
      if (target) {
        target.lastActiveAt = new Date().toISOString();
      }
    });
    touchTeacherActivity(teacher.id);

    res.json({
      token: createTeacherSessionToken(teacher.id),
      teacher: toTeacherProfile(teacher),
    });
  });

  function requireActiveTeacher(
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const store = readStore();
    const teacher = findTeacherById(store, req.teacherId!);
    if (!teacher) {
      res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
      return;
    }
    if (teacher.isDisabled) {
      res.status(403).json({ error: 'تم إيقاف هذا الحساب من قبل إدارة الموقع.' });
      return;
    }

    if ((teacher as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval) {
      res.status(403).json({
        error: 'حسابك بانتظار موافقة المشرف العام للموقع. يرجى المحاولة بعد تفعيل حسابك.',
      });
      return;
    }
    touchTeacherActivity(teacher.id);
    next();
  }

  // Protected Teacher Routes — strictly scoped to req.teacherId
  app.post('/api/teacher/heartbeat', requireTeacherAuth, requireActiveTeacher, (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/teacher/dashboard', requireTeacherAuth, requireActiveTeacher, (req: AuthenticatedRequest, res) => {
    const store = readStore();
    const teacher = findTeacherById(store, req.teacherId!);
    if (!teacher) {
      res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
      return;
    }

    const effectiveSettings = isQuizExpired(teacher.settings)
      ? { ...teacher.settings, isActive: false, examClosesAt: null }
      : teacher.settings;

    res.json({
      teacher: toTeacherProfile(teacher),
      settings: effectiveSettings,
      questions: [...teacher.questions].sort((a, b) => a.order - b.order),
      submissions: teacher.submissions,
    });
  });

  app.put('/api/teacher/settings', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const quizTitle = sanitizeString(body.quizTitle, 100);
    const quizSubtitle = sanitizeString(body.quizSubtitle, 220);

    if (quizTitle.length < 2) {
      res.status(400).json({ error: 'يرجى كتابة عنوان الاختبار.' });
      return;
    }

    let examDurationMinutes: number | null = null;
    if (
      body.examDurationMinutes !== null &&
      body.examDurationMinutes !== undefined &&
      body.examDurationMinutes !== ''
    ) {
      const parsedDuration = Math.round(Number(body.examDurationMinutes));
      if (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 480) {
        res.status(400).json({ error: 'يجب أن تكون مدة بقاء الاختبار بين 1 و 480 دقيقة.' });
        return;
      }
      examDurationMinutes = parsedDuration;
    }

    const nextIsActive = Boolean(body.isActive);
    const resetExamTimer = Boolean(body.resetExamTimer);

    try {
      const updatedSettings = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        let examClosesAt: string | null = null;
        if (nextIsActive && examDurationMinutes !== null) {
          const shouldStartFresh =
            resetExamTimer ||
            !teacher.settings.examClosesAt ||
            teacher.settings.examDurationMinutes !== examDurationMinutes ||
            !teacher.settings.isActive ||
            isQuizExpired(teacher.settings);

          examClosesAt = shouldStartFresh
            ? new Date(Date.now() + examDurationMinutes * 60_000).toISOString()
            : teacher.settings.examClosesAt!;
        }

        teacher.settings = {
          quizTitle,
          quizSubtitle,
          isActive: nextIsActive,
          preventDuplicateAttempts: Boolean(body.preventDuplicateAttempts),
          examDurationMinutes,
          examClosesAt,
        };
        return teacher.settings;
      });

      res.json({ settings: updatedSettings });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حفظ الإعدادات.' });
    }
  });

  app.post('/api/teacher/questions', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    const validation = validateQuestionPayload((req.body ?? {}) as Record<string, unknown>);
    if (validation.error || !validation.question) {
      res.status(400).json({ error: validation.error || 'بيانات السؤال غير صالحة.' });
      return;
    }

    try {
      const created = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        const maxOrder = teacher.questions.reduce((max, q) => Math.max(max, q.order), 0);
        const next: Question = {
          id: `q-${crypto.randomUUID()}`,
          ...validation.question!,
          order: maxOrder + 1,
        };
        teacher.questions.push(next);
        return next;
      });

      res.status(201).json({ question: created });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر إضافة السؤال.' });
    }
  });

  app.put('/api/teacher/questions/:id', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const validation = validateQuestionPayload((req.body ?? {}) as Record<string, unknown>);
    if (validation.error || !validation.question) {
      res.status(400).json({ error: validation.error || 'بيانات السؤال غير صالحة.' });
      return;
    }

    try {
      const updated = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        const idx = teacher.questions.findIndex((q) => q.id === id);
        if (idx === -1) throw new Error('NOT_FOUND');

        const existing = teacher.questions[idx];
        const next: Question = {
          id: existing.id,
          order: existing.order,
          ...validation.question!,
        };
        teacher.questions[idx] = next;
        return next;
      });
      res.json({ question: updated });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'السؤال غير موجود.' });
        return;
      }
      res.status(500).json({ error: 'تعذر تحديث السؤال.' });
    }
  });

  app.delete('/api/teacher/questions/:id', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    try {
      const questions = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        teacher.questions = teacher.questions
          .filter((q) => q.id !== id)
          .sort((a, b) => a.order - b.order)
          .map((q, index) => ({ ...q, order: index + 1 }));
        return teacher.questions;
      });
      res.json({ questions });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حذف السؤال.' });
    }
  });

  app.post('/api/teacher/questions/:id/move', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    const direction = (req.body ?? {}).direction === 'up' ? 'up' : 'down';

    try {
      const questions = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        const sorted = [...teacher.questions].sort((a, b) => a.order - b.order);
        const index = sorted.findIndex((q) => q.id === id);
        if (index === -1) return sorted;
        const swapIndex = direction === 'up' ? index - 1 : index + 1;
        if (swapIndex < 0 || swapIndex >= sorted.length) return sorted;

        const temp = sorted[index];
        sorted[index] = sorted[swapIndex];
        sorted[swapIndex] = temp;

        teacher.questions = sorted.map((q, idx) => ({ ...q, order: idx + 1 }));
        return teacher.questions;
      });

      res.json({ questions });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر إعادة ترتيب الأسئلة.' });
    }
  });

  app.post('/api/teacher/restore-samples', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    try {
      const questions = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        teacher.questions = createDefaultQuestions();
        return teacher.questions;
      });
      res.json({ questions });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر استعادة الأسئلة التجريبية.' });
    }
  });

  app.delete('/api/teacher/submissions/:id', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    const { id } = req.params;
    try {
      const submissions = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        teacher.submissions = teacher.submissions.filter((s) => s.id !== id);
        return teacher.submissions;
      });
      res.json({ submissions });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حذف النتيجة.' });
    }
  });

  app.delete('/api/teacher/submissions', requireTeacherAuth, requireActiveTeacher, async (req: AuthenticatedRequest, res) => {
    try {
      await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        teacher.submissions = [];
      });
      res.json({ submissions: [] });
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
        return;
      }
      res.status(500).json({ error: 'تعذر مسح النتائج.' });
    }
  });

  // Super Admin Auth & Management Routes
  app.get('/api/admin/auth-status', (_req, res) => {
    const store = readStore();
    const usesEnvPasscode = Boolean(getEnvAdminPasscode());
    const configured = Boolean(usesEnvPasscode || store.adminCredentialHash);
    res.json({ configured, usesEnvPasscode });
  });

  app.post('/api/admin/setup', async (req, res) => {
    if (getEnvAdminPasscode()) {
      res.status(409).json({ error: 'الرمز السري للمشرف العام مضبوط مسبقاً في إعدادات الخادم.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const passcode = sanitizeString(body.passcode, 64);

    if (passcode.length < 4) {
      res.status(400).json({ error: 'يجب أن يتكون رمز المشرف العام من 4 أحرف أو أرقام على الأقل.' });
      return;
    }

    try {
      await updateStore((store) => {
        if (store.adminCredentialHash) {
          throw new Error('ALREADY_CONFIGURED');
        }
        store.adminCredentialHash = hashPasscode(passcode);
      });

      res.status(201).json({ token: createAdminSessionToken() });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_CONFIGURED') {
        res.status(409).json({ error: 'تم إعداد رمز المشرف العام مسبقاً.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حفظ رمز المشرف العام.' });
    }
  });

  app.post('/api/admin/login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const passcode = sanitizeString(body.passcode, 64);
    if (!passcode) {
      res.status(400).json({ error: 'يرجى إدخال الرمز السري للمشرف العام.' });
      return;
    }

    const store = readStore();
    const envPasscode = getEnvAdminPasscode();

    if (envPasscode) {
      if (!verifyPlainPasscode(passcode, envPasscode)) {
        res.status(401).json({ error: 'الرمز السري للمشرف العام غير صحيح.' });
        return;
      }
      res.json({ token: createAdminSessionToken() });
      return;
    }

    if (!store.adminCredentialHash) {
      res.status(400).json({ error: 'يرجى إعداد الرمز السري للمشرف العام أولاً.' });
      return;
    }

    if (!verifyPasscodeHash(passcode, store.adminCredentialHash)) {
      res.status(401).json({ error: 'الرمز السري للمشرف العام غير صحيح.' });
      return;
    }

    res.json({ token: createAdminSessionToken() });
  });

  app.get('/api/admin/overview', requireAdminAuth, (_req, res) => {
    const store = readStore();
    const activeStudentsRaw = getActiveStudentsSnapshot();
    const activeTeachersMap = getActiveTeacherLastSeenMap();

    const teacherById = new Map(store.teachers.map((t) => [t.id, t]));
    const activeStudents = activeStudentsRaw.filter((entry) => {
      const t = teacherById.get(entry.teacherId);
      return Boolean(t && !t.isDisabled);
    });

    const activeStudentCountByTeacher = new Map<string, number>();
    for (const entry of activeStudents) {
      activeStudentCountByTeacher.set(
        entry.teacherId,
        (activeStudentCountByTeacher.get(entry.teacherId) ?? 0) + 1
      );
    }

    const teachers = store.teachers
      .map((t) => {
        const lastOnlineMs = activeTeachersMap.get(t.id);
        const isPendingApproval = Boolean(
          (t as TeacherWorkspace & { isPendingApproval?: boolean }).isPendingApproval
        );
        const isOnlineNow = Boolean(
          !t.isDisabled && !isPendingApproval && lastOnlineMs !== undefined
        );
        return {
          id: t.id,
          username: t.username,
          teacherName: t.teacherName,
          quizCode: t.quizCode,
          createdAt: t.createdAt,
          lastActiveAt:
            lastOnlineMs !== undefined
              ? new Date(lastOnlineMs).toISOString()
              : t.lastActiveAt ?? null,
          isOnlineNow,
          isDisabled: Boolean(t.isDisabled),
          isPendingApproval,
          quizIsActive: isQuizEffectivelyActive(t.settings),
          quizTitle: t.settings.quizTitle,
          questionCount: t.questions.length,
          submissionCount: t.submissions.length,
          activeStudentsCount: activeStudentCountByTeacher.get(t.id) ?? 0,
          isDefault: t.id === store.defaultTeacherId,
        };
      })
      .sort((a, b) => {
        if (a.isPendingApproval !== b.isPendingApproval) return a.isPendingApproval ? -1 : 1;
        if (a.isOnlineNow !== b.isOnlineNow) return a.isOnlineNow ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });

    const pendingTeachers = teachers.filter((t) => t.isPendingApproval).length;
    const enabledTeachers = teachers.filter((t) => !t.isDisabled && !t.isPendingApproval).length;
    const disabledTeachers = teachers.filter((t) => t.isDisabled).length;
    const activeTeachersNow = teachers.filter((t) => t.isOnlineNow).length;
    const totalSubmissions = teachers.reduce((sum, t) => sum + t.submissionCount, 0);
    const totalQuestions = teachers.reduce((sum, t) => sum + t.questionCount, 0);

    res.json({
      stats: {
        totalTeachers: teachers.length,
        enabledTeachers,
        disabledTeachers,
        pendingTeachers,
        activeTeachersNow,
        activeStudentsNow: activeStudents.length,
        totalSubmissions,
        totalQuestions,
      },
      teachers,
      activeStudents: activeStudents.map((entry) => ({
        sessionId: entry.sessionId,
        studentName: entry.studentName,
        grade: entry.grade,
        section: entry.section,
        quizCode: entry.quizCode,
        teacherName: teacherById.get(entry.teacherId)?.teacherName ?? '',
        startedAt: new Date(entry.startedAt).toISOString(),
        lastSeenAt: new Date(entry.lastSeenAt).toISOString(),
      })),
    });
  });

  app.patch('/api/admin/teachers/:id/approve', requireAdminAuth, async (req, res) => {
    const { id } = req.params;
    try {
      const updated = await updateStore((store) => {
        const teacher = findTeacherById(store, id);
        if (!teacher) throw new Error('NOT_FOUND');
        teacher.isPendingApproval = false;
        teacher.isDisabled = false;
        return teacher;
      });

      res.json({
        ok: true,
        teacher: {
          id: updated.id,
          isPendingApproval: false,
          isDisabled: false,
        },
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'حساب الأستاذ غير موجود.' });
        return;
      }
      res.status(500).json({ error: 'تعذر تفعيل حساب الأستاذ.' });
    }
  });

  app.patch('/api/admin/teachers/:id/status', requireAdminAuth, async (req, res) => {
    const { id } = req.params;
    const isDisabled = Boolean((req.body ?? {}).isDisabled);

    try {
      const updated = await updateStore((store) => {
        const teacher = findTeacherById(store, id);
        if (!teacher) throw new Error('NOT_FOUND');
        teacher.isDisabled = isDisabled;
        return teacher;
      });

      if (isDisabled) {
        removeTeacherActivity(updated.id);
      }

      res.json({
        ok: true,
        teacher: {
          id: updated.id,
          isDisabled: Boolean(updated.isDisabled),
        },
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'حساب الأستاذ غير موجود.' });
        return;
      }
      res.status(500).json({ error: 'تعذر تحديث حالة حساب الأستاذ.' });
    }
  });

  app.delete('/api/admin/teachers/:id', requireAdminAuth, async (req, res) => {
    const { id } = req.params;
    try {
      await updateStore((store) => {
        const index = store.teachers.findIndex((t) => t.id === id);
        if (index === -1) throw new Error('NOT_FOUND');
        store.teachers.splice(index, 1);
        if (store.defaultTeacherId === id) {
          store.defaultTeacherId = store.teachers[0]?.id ?? '';
        }
      });

      removeTeacherActivity(id);
      res.json({ ok: true, deletedId: id });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'حساب الأستاذ غير موجود.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حذف حساب الأستاذ.' });
    }
  });

  // Vite dev middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
