import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Clock } from 'lucide-react';
import {
  formatDurationSeconds,
  getQuestionTypeLabel,
  type AnswerInput,
  type PublicQuestion,
} from '../shared/quizLogic';
import { sendStudentHeartbeat } from '../utils/api';

interface QuizRunnerViewProps {
  student: { studentName: string; grade: string; section: string };
  quizCode: string;
  sessionId: string;
  questions: PublicQuestion[];
  onComplete: (answers: AnswerInput[]) => Promise<void>;
  submissionError: string | null;
}

export function QuizRunnerView({
  student,
  quizCode,
  sessionId,
  questions,
  onComplete,
  submissionError,
}: QuizRunnerViewProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState('');
  const [selectedMulti, setSelectedMulti] = useState<string[]>([]);
  const [matchSelections, setMatchSelections] = useState<Record<string, string>>({});
  const [orderItems, setOrderItems] = useState<string[]>([]);
  const [timeLeft, setTimeLeft] = useState(() => questions[0]?.timeLimitSeconds ?? 20);
  const [collectedAnswers, setCollectedAnswers] = useState<AnswerInput[]>([]);
  const [isFinishing, setIsFinishing] = useState(false);

  const blankInputRef = useRef<HTMLInputElement | null>(null);
  const lockedQuestionRef = useRef<string | null>(null);

  const currentQuestion = questions[currentIndex];
  const isLastQuestion = currentIndex === questions.length - 1;

  // Send periodic heartbeat so Admin can see active students taking exams
  useEffect(() => {
    const send = () => {
      void sendStudentHeartbeat({
        sessionId,
        quizCode,
        studentName: student.studentName,
        grade: student.grade,
        section: student.section,
      });
    };
    send();
    const interval = window.setInterval(send, 25000);
    return () => window.clearInterval(interval);
  }, [sessionId, quizCode, student.studentName, student.grade, student.section]);

  // Reset per-question timer & input whenever advancing to a new question
  useEffect(() => {
    if (!currentQuestion) return;
    lockedQuestionRef.current = null;
    setSelectedMulti([]);
    setMatchSelections({});
    setTimeLeft(currentQuestion.timeLimitSeconds);

    if (currentQuestion.type === 'ordering') {
      const initialOrder = [...(currentQuestion.options ?? [])];
      setOrderItems(initialOrder);
      setSelectedAnswer(initialOrder.length > 0 ? JSON.stringify(initialOrder) : '');
    } else {
      setOrderItems([]);
      setSelectedAnswer('');
    }

    if (currentQuestion.type === 'fill_blank' || currentQuestion.type === 'numeric') {
      const id = window.setTimeout(() => blankInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [currentIndex, currentQuestion]);

  // Countdown tick for the active question
  useEffect(() => {
    if (!currentQuestion || isFinishing) return;

    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [currentIndex, currentQuestion, isFinishing]);

  // Automatically hide question and advance when timer reaches 0
  useEffect(() => {
    if (!currentQuestion || isFinishing) return;
    if (timeLeft === 0) {
      advanceQuestion(true, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  async function advanceQuestion(timedOut: boolean, rawAnswer: string) {
    if (!currentQuestion) return;
    // Prevent double-firing on simultaneous click + timer zero
    if (lockedQuestionRef.current === currentQuestion.id) return;
    lockedQuestionRef.current = currentQuestion.id;

    const entry: AnswerInput = {
      questionId: currentQuestion.id,
      studentAnswer: timedOut ? '' : rawAnswer.trim(),
      timedOut,
    };

    const nextCollected = [...collectedAnswers, entry];
    setCollectedAnswers(nextCollected);

    if (isLastQuestion) {
      setIsFinishing(true);
      try {
        await onComplete(nextCollected);
      } catch {
        setIsFinishing(false);
        lockedQuestionRef.current = null;
      }
    } else {
      setCurrentIndex((prev) => prev + 1);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedAnswer.trim() || isFinishing) return;
    advanceQuestion(false, selectedAnswer);
  }

  if (!currentQuestion) {
    return null;
  }

  const totalSeconds = Math.max(1, currentQuestion.timeLimitSeconds);
  const timerPercent = Math.max(0, Math.min(100, (timeLeft / totalSeconds) * 100));
  const isUrgent = timeLeft <= 5;

  return (
    <section
      aria-label="الاختبار النشط"
      className="max-w-xl mx-auto space-y-4"
      data-testid="quiz-runner"
    >
      {/* Student & Progress Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-400 px-1">
        <div>
          <span>{student.studentName}</span>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <span>{student.grade} ({student.section})</span>
        </div>
        <div className="tabular-nums font-semibold text-slate-200">
          السؤال {currentIndex + 1} من {questions.length}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={currentQuestion.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-7 space-y-6"
        >
          {/* Timer Header + Bar */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs sm:text-sm font-medium text-slate-400">
                <span>{getQuestionTypeLabel(currentQuestion.type)}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="tabular-nums">{currentQuestion.points} درجة</span>
              </div>

              <div
                aria-live="polite"
                className={`flex items-center gap-1.5 font-mono-num text-base sm:text-lg font-semibold ${
                  isUrgent ? 'text-red-400' : 'text-sky-400'
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span data-testid="question-timer">{formatDurationSeconds(timeLeft)}</span>
              </div>
            </div>

            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-500 ${
                  isUrgent ? 'bg-red-500' : 'bg-sky-500'
                }`}
                style={{ width: `${timerPercent}%` }}
              />
            </div>

            {isUrgent && timeLeft > 0 && (
              <p className="text-xs font-semibold text-red-400">
                أوشك الوقت على الانتهاء — سيتم إخفاء السؤال تلقائياً
              </p>
            )}
          </div>

          {/* Question Prompt */}
          <h2 className="text-lg sm:text-xl font-bold text-slate-50 leading-relaxed">
            {currentQuestion.prompt}
          </h2>

          {/* Answer Controls */}
          <form onSubmit={handleFormSubmit} className="space-y-5">
            {currentQuestion.type === 'true_false' && (
              <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="اختر صح أو خطأ">
                {[
                  { value: 'true', label: 'صح' },
                  { value: 'false', label: 'خطأ' },
                ].map((opt) => {
                  const active = selectedAnswer === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelectedAnswer(opt.value)}
                      className={`min-h-[56px] px-4 py-3.5 rounded-xl border text-base font-bold transition-colors flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        active
                          ? 'bg-sky-950/70 border-sky-500 text-sky-200'
                          : 'bg-slate-950 border-slate-700 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {active && <Check className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'multiple_choice' && (
              <div className="space-y-2.5" role="radiogroup" aria-label="اختر الإجابة الصحيحة">
                {(currentQuestion.options ?? []).map((opt, idx) => {
                  const active = selectedAnswer === opt;
                  return (
                    <button
                      key={`${opt}-${idx}`}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelectedAnswer(opt)}
                      className={`w-full min-h-[50px] px-4 py-3 rounded-xl border text-right text-base font-medium transition-colors flex items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        active
                          ? 'bg-sky-950/70 border-sky-500 text-sky-200 font-semibold'
                          : 'bg-slate-950 border-slate-700 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <span>{opt}</span>
                      <span
                        aria-hidden="true"
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          active ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-600'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'fill_blank' && (
              <div>
                <label
                  htmlFor="fill-blank-answer"
                  className="block text-sm font-semibold text-slate-200 mb-2"
                >
                  اكتب الكلمة أو العبارة المناسبة في الفراغ
                </label>
                <input
                  ref={blankInputRef}
                  id="fill-blank-answer"
                  type="text"
                  value={selectedAnswer}
                  onChange={(e) => setSelectedAnswer(e.target.value)}
                  placeholder="اكتب إجابتك هنا..."
                  autoComplete="off"
                  className="w-full min-h-[50px] px-4 py-3 bg-slate-950 border border-slate-700 rounded-xl text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                />
              </div>
            )}

            {currentQuestion.type === 'multiple_select' && (
              <div className="space-y-2.5" role="group" aria-label="اختر جميع الإجابات الصحيحة">
                <p className="text-xs text-slate-400">يمكنك اختيار أكثر من إجابة واحدة</p>
                {(currentQuestion.options ?? []).map((opt, idx) => {
                  const active = selectedMulti.includes(opt);
                  return (
                    <button
                      key={`${opt}-${idx}`}
                      type="button"
                      role="checkbox"
                      aria-checked={active}
                      onClick={() => {
                        const next = active
                          ? selectedMulti.filter((item) => item !== opt)
                          : [...selectedMulti, opt];
                        setSelectedMulti(next);
                        setSelectedAnswer(next.length > 0 ? JSON.stringify(next) : '');
                      }}
                      className={`w-full min-h-[50px] px-4 py-3 rounded-xl border text-right text-base font-medium transition-colors flex items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                        active
                          ? 'bg-sky-950/70 border-sky-500 text-sky-200 font-semibold'
                          : 'bg-slate-950 border-slate-700 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <span>{opt}</span>
                      <span
                        aria-hidden="true"
                        className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                          active ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-600'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'matching' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">اختر ما يطابق كل عنصر من القائمة المنسدلة</p>
                {(currentQuestion.options ?? []).map((leftItem, idx) => {
                  const chosen = matchSelections[leftItem] ?? '';
                  const choices = currentQuestion.matchChoices ?? [];
                  return (
                    <div
                      key={`${leftItem}-${idx}`}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center bg-slate-950 border border-slate-800 rounded-xl p-3"
                    >
                      <div className="text-sm font-semibold text-slate-100">{leftItem}</div>
                      <select
                        aria-label={`مطابقة ${leftItem}`}
                        value={chosen}
                        onChange={(e) => {
                          const next = { ...matchSelections, [leftItem]: e.target.value };
                          setMatchSelections(next);
                          const allLefts = currentQuestion.options ?? [];
                          const allFilled =
                            allLefts.length > 0 && allLefts.every((l) => Boolean(next[l]?.trim()));
                          setSelectedAnswer(allFilled ? JSON.stringify(next) : '');
                        }}
                        className="w-full min-h-[42px] px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      >
                        <option value="">— اختر المطابق —</option>
                        {choices.map((choice, cIdx) => (
                          <option key={`${choice}-${cIdx}`} value={choice}>
                            {choice}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}

            {currentQuestion.type === 'ordering' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-400">
                  رتّب العناصر من الأعلى (1) إلى الأسفل ({orderItems.length}) باستخدام الأسهم
                </p>
                {orderItems.map((item, idx) => (
                  <div
                    key={`${item}-${idx}`}
                    className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-700 rounded-xl px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-slate-800 text-sky-400 font-mono-num text-xs font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="text-sm sm:text-base font-medium text-slate-100 truncate">
                        {item}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label="تحريك للأعلى"
                        onClick={() => {
                          if (idx === 0) return;
                          const next = [...orderItems];
                          const tmp = next[idx - 1];
                          next[idx - 1] = next[idx];
                          next[idx] = tmp;
                          setOrderItems(next);
                          setSelectedAnswer(JSON.stringify(next));
                        }}
                        className="p-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-30 text-slate-200"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderItems.length - 1}
                        aria-label="تحريك للأسفل"
                        onClick={() => {
                          if (idx === orderItems.length - 1) return;
                          const next = [...orderItems];
                          const tmp = next[idx + 1];
                          next[idx + 1] = next[idx];
                          next[idx] = tmp;
                          setOrderItems(next);
                          setSelectedAnswer(JSON.stringify(next));
                        }}
                        className="p-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-30 text-slate-200"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {currentQuestion.type === 'numeric' && (
              <div>
                <label
                  htmlFor="numeric-answer"
                  className="block text-sm font-semibold text-slate-200 mb-2"
                >
                  أدخل الإجابة الرقمية (أرقام فقط)
                </label>
                <input
                  ref={blankInputRef}
                  id="numeric-answer"
                  type="text"
                  inputMode="decimal"
                  value={selectedAnswer}
                  onChange={(e) => setSelectedAnswer(e.target.value)}
                  placeholder="مثال: 60 أو 3.5"
                  autoComplete="off"
                  className="w-full min-h-[50px] px-4 py-3 bg-slate-950 border border-slate-700 rounded-xl text-base font-mono-num text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                />
              </div>
            )}

            {submissionError && (
              <div
                role="alert"
                className="bg-red-950/60 border border-red-800 text-red-300 text-sm rounded-lg px-3.5 py-2.5"
              >
                {submissionError}
              </div>
            )}

            <button
              type="submit"
              disabled={!selectedAnswer.trim() || isFinishing}
              className="w-full min-h-[48px] px-6 py-3 bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-400 text-white font-semibold text-base rounded-lg transition-colors flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
            >
              <span>
                {isFinishing
                  ? 'جاري احتساب النتيجة...'
                  : isLastQuestion
                  ? 'إرسال وإنهاء الاختبار'
                  : 'إرسال الإجابة والانتقال للتالي'}
              </span>
              {!isFinishing && <ArrowLeft className="w-4 h-4" aria-hidden="true" />}
            </button>
          </form>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
