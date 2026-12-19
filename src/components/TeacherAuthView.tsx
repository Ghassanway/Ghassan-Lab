import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Lock, UserPlus } from 'lucide-react';
import {
  fetchTeacherAuthStatus,
  loginTeacher,
  registerTeacher,
  setupDefaultTeacherPasscode,
  type TeacherAuthStatus,
  type TeacherProfile,
} from '../utils/api';

interface TeacherAuthViewProps {
  onAuthenticated: (token: string, teacher: TeacherProfile) => void;
  onCancel: () => void;
}

type AuthTab = 'login' | 'register' | 'claim_default';

export function TeacherAuthView({ onAuthenticated, onCancel }: TeacherAuthViewProps) {
  const [status, setStatus] = useState<TeacherAuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<AuthTab>('login');
  const [loading, setLoading] = useState(true);

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [loginPasscode, setLoginPasscode] = useState('');

  // Register fields
  const [teacherName, setTeacherName] = useState('');
  const [username, setUsername] = useState('');
  const [registerPasscode, setRegisterPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');

  // Claim default account fields
  const [defaultTeacherName, setDefaultTeacherName] = useState('الأستاذ الرئيسي');
  const [defaultPasscode, setDefaultPasscode] = useState('');
  const [defaultConfirmPasscode, setDefaultConfirmPasscode] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [pendingInfo, setPendingInfo] = useState<{
    message: string;
    username: string;
    quizCode: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetchTeacherAuthStatus()
      .then((res) => {
        if (!active) return;
        setStatus(res);
        setActiveTab(res.hasAnyClaimedAccount ? 'login' : 'register');
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
        setError('تعذر التحقق من حالة بوابة الأستاذ.');
      });
    return () => {
      active = false;
    };
  }, []);

  function switchTab(next: AuthTab) {
    setActiveTab(next);
    setError(null);
    setPendingInfo(null);
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!identifier.trim() || !loginPasscode.trim()) {
      setError('يرجى إدخال اسم المستخدم (أو كود الاختبار) والرمز السري.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginTeacher({
        identifier: identifier.trim(),
        passcode: loginPasscode.trim(),
      });
      onAuthenticated(res.token, res.teacher);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'اسم المستخدم أو الرمز السري غير صحيح.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (teacherName.trim().length < 2) {
      setError('يرجى كتابة اسم الأستاذ (حرفين على الأقل).');
      return;
    }
    if (username.trim().length < 3 || /\s/.test(username.trim())) {
      setError('يرجى كتابة اسم مستخدم بدون مسافات (3 أحرف على الأقل).');
      return;
    }
    if (registerPasscode.trim().length < 4) {
      setError('يجب أن يتكون الرمز السري من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    if (registerPasscode !== confirmPasscode) {
      setError('كلمتا الرمز السري غير متطابقتين.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerTeacher({
        teacherName: teacherName.trim(),
        username: username.trim(),
        passcode: registerPasscode.trim(),
      });
      if (res.pendingApproval || !res.token) {
        setPendingInfo({
          message:
            res.message ||
            'تم إنشاء حسابك بنجاح وهو بانتظار موافقة المشرف العام للموقع قبل أن تتمكن من الدخول وإنشاء الأسئلة.',
          username: res.teacher.username,
          quizCode: res.teacher.quizCode,
        });
        setTeacherName('');
        setUsername('');
        setRegisterPasscode('');
        setConfirmPasscode('');
        return;
      }
      onAuthenticated(res.token, res.teacher);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء حساب الأستاذ.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClaimDefaultSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (defaultPasscode.trim().length < 4) {
      setError('يجب أن يتكون الرمز السري من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    if (defaultPasscode !== defaultConfirmPasscode) {
      setError('كلمتا الرمز السري غير متطابقتين.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await setupDefaultTeacherPasscode(
        defaultPasscode.trim(),
        defaultTeacherName.trim()
      );
      onAuthenticated(res.token, res.teacher);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تفعيل الحساب الرئيسي.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8 text-center">
        <p className="text-sm text-slate-300">جاري تحميل بوابة الأستاذ...</p>
      </div>
    );
  }

  return (
    <section
      className="max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8 space-y-5"
      data-testid="teacher-auth-view"
    >
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-slate-50">
          {activeTab === 'register' ? (
            <UserPlus className="w-5 h-5 text-sky-400 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="w-5 h-5 text-sky-400 shrink-0" aria-hidden="true" />
          )}
          <h1 className="text-xl font-bold">
            {activeTab === 'register'
              ? 'إنشاء حساب أستاذ جديد'
              : activeTab === 'claim_default'
              ? 'تفعيل الحساب الرئيسي'
              : 'دخول حساب الأستاذ'}
          </h1>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">
          {activeTab === 'register'
            ? 'أنشئ حساباً مستقلاً لتحصل على كود اختبار خاص بك وأسئلة ونتائج منفصلة لطلابك.'
            : activeTab === 'claim_default'
            ? 'أنشئ رمزاً للحساب الرئيسي (admin) لإدارة الاختبار التجريبي.'
            : 'أدخل اسم المستخدم (أو كود الاختبار) والرمز السري للدخول إلى لوحتك الخاصة.'}
        </p>
      </div>

      {pendingInfo && (
        <div
          role="status"
          className="bg-amber-950/50 border border-amber-700/70 rounded-xl p-4 space-y-2.5 text-sm text-amber-100"
        >
          <p className="font-bold text-amber-300">تم استلام طلب التسجيل بنجاح</p>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-200">{pendingInfo.message}</p>
          <p className="text-xs text-slate-300">
            اسم المستخدم: <span className="font-mono-num text-sky-300">{pendingInfo.username}</span> · كود
            الاختبار: <span className="font-mono-num text-sky-300">{pendingInfo.quizCode}</span>
          </p>
          <button
            type="button"
            onClick={() => {
              setIdentifier(pendingInfo.username);
              switchTab('login');
            }}
            className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-lg"
          >
            الانتقال إلى تسجيل الدخول
          </button>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
        <button
          type="button"
          onClick={() => switchTab('login')}
          className={`py-2 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors ${
            activeTab === 'login'
              ? 'bg-slate-800 text-slate-50 shadow-sm'
              : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          تسجيل الدخول
        </button>
        <button
          type="button"
          onClick={() => switchTab('register')}
          className={`py-2 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors ${
            activeTab === 'register'
              ? 'bg-slate-800 text-slate-50 shadow-sm'
              : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          حساب أستاذ جديد
        </button>
      </div>

      {activeTab === 'login' && (
        <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="teacher-identifier"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              اسم المستخدم أو كود الاختبار
            </label>
            <input
              id="teacher-identifier"
              type="text"
              autoFocus
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="مثال: ahmed أو 1000"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-passcode"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              الرمز السري
            </label>
            <input
              id="teacher-passcode"
              type="password"
              value={loginPasscode}
              onChange={(e) => setLoginPasscode(e.target.value)}
              placeholder="أدخل الرمز السري"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 bg-red-950/60 border border-red-800 text-red-300 text-sm rounded-lg px-3.5 py-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] px-5 py-2.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {submitting ? 'جاري التحقق...' : 'دخول اللوحة'}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[46px] px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-lg transition-colors"
            >
              رجوع
            </button>
          </div>
        </form>
      )}

      {activeTab === 'register' && (
        <form onSubmit={handleRegisterSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="register-teacher-name"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              اسم الأستاذ (يظهر للطلاب)
            </label>
            <input
              id="register-teacher-name"
              type="text"
              autoFocus
              value={teacherName}
              onChange={(e) => setTeacherName(e.target.value)}
              placeholder="مثال: أ. محمد العلي"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="register-username"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              اسم المستخدم للدخول (بدون مسافات)
            </label>
            <input
              id="register-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="مثال: mohammed_1"
              dir="ltr"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 text-right"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="register-passcode"
                className="block text-sm font-semibold text-slate-200 mb-1.5"
              >
                الرمز السري
              </label>
              <input
                id="register-passcode"
                type="password"
                value={registerPasscode}
                onChange={(e) => setRegisterPasscode(e.target.value)}
                placeholder="4 أحرف على الأقل"
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              />
            </div>

            <div>
              <label
                htmlFor="register-passcode-confirm"
                className="block text-sm font-semibold text-slate-200 mb-1.5"
              >
                تأكيد الرمز
              </label>
              <input
                id="register-passcode-confirm"
                type="password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="أعد كتابة الرمز"
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 bg-red-950/60 border border-red-800 text-red-300 text-sm rounded-lg px-3.5 py-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] px-5 py-2.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {submitting ? 'جاري الإنشاء...' : 'إنشاء الحساب والدخول'}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[46px] px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-lg transition-colors"
            >
              رجوع
            </button>
          </div>
        </form>
      )}

      {activeTab === 'claim_default' && (
        <form onSubmit={handleClaimDefaultSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="default-teacher-name"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              اسم الأستاذ
            </label>
            <input
              id="default-teacher-name"
              type="text"
              value={defaultTeacherName}
              onChange={(e) => setDefaultTeacherName(e.target.value)}
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-passcode-setup"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              الرمز السري الجديد (اسم المستخدم: {status?.defaultUsername || 'admin'})
            </label>
            <input
              id="teacher-passcode-setup"
              type="password"
              value={defaultPasscode}
              onChange={(e) => setDefaultPasscode(e.target.value)}
              placeholder="أدخل 4 أحرف أو أرقام على الأقل"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-passcode-confirm"
              className="block text-sm font-semibold text-slate-200 mb-1.5"
            >
              تأكيد الرمز السري
            </label>
            <input
              id="teacher-passcode-confirm"
              type="password"
              value={defaultConfirmPasscode}
              onChange={(e) => setDefaultConfirmPasscode(e.target.value)}
              placeholder="أعد كتابة الرمز للتأكيد"
              className="w-full min-h-[46px] px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 bg-red-950/60 border border-red-800 text-red-300 text-sm rounded-lg px-3.5 py-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] px-5 py-2.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {submitting ? 'جاري الحفظ...' : 'حفظ الرمز والدخول'}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[46px] px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium rounded-lg transition-colors"
            >
              رجوع
            </button>
          </div>
        </form>
      )}

      {status && !status.defaultClaimed && activeTab !== 'claim_default' && (
        <div className="pt-2 border-t border-slate-800 text-center">
          <button
            type="button"
            onClick={() => switchTab('claim_default')}
            className="text-xs font-medium text-slate-400 hover:text-sky-400 transition-colors"
          >
            تفعيل حساب الاختبار الافتراضي ({status.defaultUsername}) لأول مرة
          </button>
        </div>
      )}
    </section>
  );
}
