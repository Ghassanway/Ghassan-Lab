import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTeacherSessionToken,
  hashPasscode,
  verifyPasscodeHash,
  verifyTeacherSessionToken,
} from './auth';
import {
  findTeacherByQuizCode,
  generateUniqueQuizCode,
  type QuizStoreData,
} from './store';

test('scrypt passcode hashing verifies matching passcodes and rejects wrong ones', () => {
  const hash = hashPasscode('secret123');
  assert.equal(verifyPasscodeHash('secret123', hash), true);
  assert.equal(verifyPasscodeHash('wrong123', hash), false);
  assert.equal(verifyPasscodeHash('secret123', 'invalid-format'), false);
});

test('teacher session token embeds and verifies teacherId strictly', () => {
  const token = createTeacherSessionToken('teacher-abc');
  const verified = verifyTeacherSessionToken(`Bearer ${token}`);
  assert.deepEqual(verified, { teacherId: 'teacher-abc' });

  // Tampered token must fail
  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifyTeacherSessionToken(`Bearer ${tampered}`), null);
  assert.equal(verifyTeacherSessionToken(undefined), null);
});

test('findTeacherByQuizCode and generateUniqueQuizCode isolate teacher workspaces', () => {
  const store: QuizStoreData = {
    version: 2,
    defaultTeacherId: 't1',
    teachers: [
      {
        id: 't1',
        username: 'admin',
        teacherName: 'الأستاذ الأول',
        quizCode: '1000',
        credentialHash: null,
        createdAt: '2026-12-04T00:00:00Z',
        settings: {
          quizTitle: 'اختبار 1',
          quizSubtitle: '',
          isActive: true,
          preventDuplicateAttempts: true,
        },
        questions: [],
        submissions: [],
      },
      {
        id: 't2',
        username: 'sara_math',
        teacherName: 'أ. سارة',
        quizCode: '482910',
        credentialHash: null,
        createdAt: '2026-12-04T00:00:00Z',
        settings: {
          quizTitle: 'اختبار الرياضيات',
          quizSubtitle: '',
          isActive: true,
          preventDuplicateAttempts: true,
        },
        questions: [],
        submissions: [],
      },
    ],
  };

  assert.equal(findTeacherByQuizCode(store, undefined)?.id, 't1');
  assert.equal(findTeacherByQuizCode(store, '482910')?.id, 't2');
  assert.equal(findTeacherByQuizCode(store, 'SARA_MATH')?.id, 't2');
  assert.equal(findTeacherByQuizCode(store, '999999'), undefined);

  const generated = generateUniqueQuizCode(store.teachers);
  assert.equal(generated.length, 6);
  assert.notEqual(generated, '1000');
  assert.notEqual(generated, '482910');
});
