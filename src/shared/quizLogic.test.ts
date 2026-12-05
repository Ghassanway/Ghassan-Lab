import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAnswerDisplay,
  formatDurationSeconds,
  gradeSubmission,
  isAnswerCorrect,
  normalizeArabicText,
  sortSubmissions,
  stripCorrectAnswers,
  type Question,
  type Submission,
} from './quizLogic';

test('normalizeArabicText normalizes alef, teh marbuta, tashkeel, digits, and spacing', () => {
  assert.equal(normalizeArabicText('  الْقَاهِرَةُ  '), 'القاهره');
  assert.equal(normalizeArabicText('أحمد وإبراهيم وآدم'), 'احمد وابراهيم وادم');
  assert.equal(normalizeArabicText('٢٠٢٦'), '2026');
  assert.equal(normalizeArabicText('  موسى   '), 'موسي');
});

test('isAnswerCorrect evaluates true_false, fill_blank, and multiple_choice accurately', () => {
  const tfQ: Question = {
    id: 'q1',
    type: 'true_false',
    prompt: 'تدور الأرض حول الشمس',
    correctAnswer: 'true',
    points: 2,
    timeLimitSeconds: 20,
    order: 1,
  };
  assert.equal(isAnswerCorrect(tfQ, 'true', false), true);
  assert.equal(isAnswerCorrect(tfQ, 'صح', false), true);
  assert.equal(isAnswerCorrect(tfQ, 'false', false), false);
  assert.equal(isAnswerCorrect(tfQ, 'true', true), false);

  const blankQ: Question = {
    id: 'q2',
    type: 'fill_blank',
    prompt: 'عاصمة المملكة العربية السعودية هي ____',
    correctAnswer: 'الرياض، مدينة الرياض',
    points: 3,
    timeLimitSeconds: 30,
    order: 2,
  };
  assert.equal(isAnswerCorrect(blankQ, 'الرياض', false), true);
  assert.equal(isAnswerCorrect(blankQ, '  مدينه الرياض  ', false), true);
  assert.equal(isAnswerCorrect(blankQ, 'جدة', false), false);
  assert.equal(isAnswerCorrect(blankQ, '', false), false);

  const mcQ: Question = {
    id: 'q3',
    type: 'multiple_choice',
    prompt: 'عدد أيام السنة الميلادية العادية هو:',
    options: ['360', '365', '366', '354'],
    correctAnswer: '365',
    points: 2,
    timeLimitSeconds: 25,
    order: 3,
  };
  assert.equal(isAnswerCorrect(mcQ, '٣٦٥', false), true);
  assert.equal(isAnswerCorrect(mcQ, '366', false), false);
});

test('gradeSubmission calculates totalScore, maxScore, and handles timedOut questions', () => {
  const questions: Question[] = [
    {
      id: 'q1',
      type: 'true_false',
      prompt: 'سؤال 1',
      correctAnswer: 'false',
      points: 2,
      timeLimitSeconds: 20,
      order: 1,
    },
    {
      id: 'q2',
      type: 'fill_blank',
      prompt: 'سؤال 2',
      correctAnswer: 'الأكسجين',
      points: 3,
      timeLimitSeconds: 30,
      order: 2,
    },
    {
      id: 'q3',
      type: 'multiple_choice',
      prompt: 'سؤال 3',
      options: ['أ', 'ب', 'ج'],
      correctAnswer: 'ب',
      points: 5,
      timeLimitSeconds: 25,
      order: 3,
    },
  ];

  const result = gradeSubmission(questions, [
    { questionId: 'q1', studentAnswer: 'false', timedOut: false },
    { questionId: 'q2', studentAnswer: 'الاكسجين', timedOut: true }, // expired -> 0 pts
    { questionId: 'q3', studentAnswer: 'ب', timedOut: false },
  ]);

  assert.equal(result.maxScore, 10);
  assert.equal(result.totalScore, 7);
  assert.equal(result.answers[0].isCorrect, true);
  assert.equal(result.answers[1].isCorrect, false);
  assert.equal(result.answers[1].timedOut, true);
  assert.equal(result.answers[1].studentAnswer, '');
  assert.equal(result.answers[2].pointsEarned, 5);
});

test('stripCorrectAnswers removes correctAnswer before sending quiz to students', () => {
  const questions: Question[] = [
    {
      id: 'q1',
      type: 'true_false',
      prompt: 'اختبار',
      correctAnswer: 'true',
      points: 1,
      timeLimitSeconds: 15,
      order: 1,
    },
  ];

  const stripped = stripCorrectAnswers(questions);
  assert.equal(stripped.length, 1);
  assert.equal('correctAnswer' in stripped[0], false);
});

test('sortSubmissions sorts by grade -> section -> name by default, and by score_desc', () => {
  const base: Submission[] = [
    {
      id: '1',
      studentName: 'يوسف كريم',
      grade: 'السادس',
      section: 'ب',
      submittedAt: '2026-12-01T10:00:00Z',
      totalScore: 8,
      maxScore: 10,
      answers: [],
    },
    {
      id: '2',
      studentName: 'أحمد علي',
      grade: 'الخامس',
      section: 'أ',
      submittedAt: '2026-12-01T10:05:00Z',
      totalScore: 10,
      maxScore: 10,
      answers: [],
    },
    {
      id: '3',
      studentName: 'باسم حسن',
      grade: 'السادس',
      section: 'أ',
      submittedAt: '2026-12-01T10:02:00Z',
      totalScore: 6,
      maxScore: 10,
      answers: [],
    },
  ];

  const byDefault = sortSubmissions(base, 'default');
  assert.deepEqual(
    byDefault.map((s) => s.id),
    ['2', '3', '1']
  );

  const byScoreDesc = sortSubmissions(base, 'score_desc');
  assert.deepEqual(
    byScoreDesc.map((s) => s.id),
    ['2', '1', '3']
  );
});

test('formatDurationSeconds and formatAnswerDisplay work properly', () => {
  assert.equal(formatDurationSeconds(65), '01:05');
  assert.equal(formatAnswerDisplay('true_false', 'true', false), 'صح');
  assert.equal(formatAnswerDisplay('fill_blank', 'anything', true), 'انتهى الوقت');
});
