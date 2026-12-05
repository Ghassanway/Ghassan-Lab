import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  gradeSubmission,
  normalizeArabicText,
  normalizeTrueFalseValue,
  stripCorrectAnswers,
  type AnswerInput,
  type Question,
  type QuestionType,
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

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_TYPES: QuestionType[] = ['true_false', 'fill_blank', 'multiple_choice'];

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

    const sorted = [...teacher.questions].sort((a, b) => a.order - b.order);
    const totalPoints = sorted.reduce((sum, q) => sum + q.points, 0);

    res.json({
      quizCode: teacher.quizCode,
      teacherName: teacher.teacherName,
      settings: teacher.settings,
      totalQuestions: sorted.length,
      totalPoints,
      questions: teacher.settings.isActive ? stripCorrectAnswers(sorted) : [],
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

  // Grade student submission strictly against target teacher's quiz
  app.post('/api/quiz/submit', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const studentName = sanitizeString(body.studentName, 80);
    const grade = sanitizeString(body.grade, 40);
    const section = sanitizeString(body.section, 40);
    const quizCode = sanitizeString(body.quizCode, 40);
    const rawAnswers = Array.isArray(body.answers) ? body.answers : [];

    if (studentName.length < 2 || !grade || !section) {
      res.status(400).json({ error: 'بيانات الطالب غير مكتملة.' });
      return;
    }

    const answers: AnswerInput[] = rawAnswers.map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      return {
        questionId: sanitizeString(entry.questionId, 80),
        studentAnswer: sanitizeString(entry.studentAnswer, 250),
        timedOut: Boolean(entry.timedOut),
      };
    });

    try {
      const submission = await updateStore((store) => {
        const teacher = findTeacherByQuizCode(store, quizCode || null);
        if (!teacher) {
          throw new Error('QUIZ_NOT_FOUND');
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

      res.status(201).json({ submission });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'QUIZ_NOT_FOUND') {
        res.status(404).json({ error: 'لم يتم العثور على الاختبار المطلوب.' });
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
        const teacher: TeacherWorkspace = {
          id: `teacher-${crypto.randomUUID()}`,
          username: normalizedUsername,
          teacherName,
          quizCode,
          credentialHash: hashPasscode(passcode),
          createdAt: new Date().toISOString(),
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
        token: createTeacherSessionToken(created.id),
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
        if (defaultTeacher.credentialHash) {
          throw new Error('ALREADY_CLAIMED');
        }
        defaultTeacher.credentialHash = hashPasscode(passcode);
        if (teacherName.length >= 2) {
          defaultTeacher.teacherName = teacherName;
        }
        return defaultTeacher;
      });

      res.status(201).json({
        token: createTeacherSessionToken(teacher.id),
        teacher: toTeacherProfile(teacher),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
        res.status(409).json({ error: 'تم إعداد رمز الأستاذ الرئيسي مسبقاً.' });
        return;
      }
      res.status(500).json({ error: 'تعذر حفظ رمز الأستاذ.' });
    }
  });

  // Teacher login by username or quizCode + passcode
  app.post('/api/teacher/login', (req, res) => {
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

    const envPasscode = getEnvTeacherPasscode();
    if (envPasscode && teacher.id === store.defaultTeacherId) {
      if (!verifyPlainPasscode(passcode, envPasscode)) {
        res.status(401).json({ error: 'اسم المستخدم أو الرمز السري غير صحيح.' });
        return;
      }
      res.json({
        token: createTeacherSessionToken(teacher.id),
        teacher: toTeacherProfile(teacher),
      });
      return;
    }

    if (!teacher.credentialHash) {
      res.status(400).json({ error: 'يرجى إعداد رمز الدخول لهذا الحساب أولاً.' });
      return;
    }

    if (!verifyPasscodeHash(passcode, teacher.credentialHash)) {
      res.status(401).json({ error: 'اسم المستخدم أو الرمز السري غير صحيح.' });
      return;
    }

    res.json({
      token: createTeacherSessionToken(teacher.id),
      teacher: toTeacherProfile(teacher),
    });
  });

  // Protected Teacher Routes — strictly scoped to req.teacherId
  app.get('/api/teacher/dashboard', requireTeacherAuth, (req: AuthenticatedRequest, res) => {
    const store = readStore();
    const teacher = findTeacherById(store, req.teacherId!);
    if (!teacher) {
      res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
      return;
    }

    res.json({
      teacher: toTeacherProfile(teacher),
      settings: teacher.settings,
      questions: [...teacher.questions].sort((a, b) => a.order - b.order),
      submissions: teacher.submissions,
    });
  });

  app.put('/api/teacher/settings', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const quizTitle = sanitizeString(body.quizTitle, 100);
    const quizSubtitle = sanitizeString(body.quizSubtitle, 220);

    if (quizTitle.length < 2) {
      res.status(400).json({ error: 'يرجى كتابة عنوان الاختبار.' });
      return;
    }

    try {
      const updatedSettings = await updateStore((store) => {
        const teacher = findTeacherById(store, req.teacherId!);
        if (!teacher) throw new Error('UNAUTHORIZED');

        teacher.settings = {
          quizTitle,
          quizSubtitle,
          isActive: Boolean(body.isActive),
          preventDuplicateAttempts: Boolean(body.preventDuplicateAttempts),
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

  app.post('/api/teacher/questions', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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

  app.put('/api/teacher/questions/:id', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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

  app.delete('/api/teacher/questions/:id', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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

  app.post('/api/teacher/questions/:id/move', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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

  app.post('/api/teacher/restore-samples', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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

  app.delete('/api/teacher/submissions/:id', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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

  app.delete('/api/teacher/submissions', requireTeacherAuth, async (req: AuthenticatedRequest, res) => {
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
