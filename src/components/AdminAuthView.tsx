import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import {
  fetchAdminAuthStatus,
  loginAdmin,
  setupAdminPasscode,
  type AdminAuthStatus,
} from '../utils/api';

interface AdminAuthViewProps {
  onAuthenticated: (token: string) => void;
  onCancel: () => void;
}

export function AdminAuthView({ onAuthenticated, onCancel }: AdminAuthViewProps) {
  const [status, setStatus] = useState<AdminAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetchAdminAuthStatus()
      .then((res) => {
        if (!active) return;
        setStatus(res);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
        setError('تعذر التحقق من حالة بوابة المشرف العام.');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!passcode.trim()) {
      setError('يرجى إدخال الرمز السري للمشرف العام.');
      return;
    }

    if (!status?.configured) {
      if (passcode.trim().length < 4) {
        setError('يجب أن يتكون الرمز السري من 4 أحرف أو أرقام على الأقل.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('كلمتا الرمز السري غير متطابقتين.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = status?.configured
        ? await loginAdmin(passcode.trim())
        : await setupAdminPasscode(passcode.trim());
      onAuthenticated(res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-300">
        جاري التحقق من بوابة إدارة الموقع...
      </div>
    );
  }

  const isSetupMode = !status?.configured;

  return (
    <div className="max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5 text-amber-400" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-slate-50">
            {isSetupMode ? 'إعداد رمز المشرف العام' : 'دخول المشرف العام'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {isSetupMode
              ? 'عيّن رمزاً سرياً خاصاً بك لإدارة جميع الأساتذة ومراقبة النشاط.'
              : 'أدخل الرمز السري لإدارة الأساتذة والاطلاع على الإحصائيات.'}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 bg-red-950/60 border border-red-800/80 text-red-200 rounded-lg p-3 text-xs sm:text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="admin-passcode" className="block text-sm font-medium text-slate-200">
            {isSetupMode ? 'الرمز السري الجديد للمشرف العام' : 'الرمز السري'}
          </label>
          <input
            id="admin-passcode"
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={isSetupMode ? '4 أحرف أو أرقام على الأقل' : 'أدخل الرمز السري'}
            autoComplete={isSetupMode ? 'new-password' : 'current-password'}
            className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />
        </div>

        {isSetupMode && (
          <div className="space-y-1.5">
            <label
              htmlFor="admin-confirm-passcode"
              className="block text-sm font-medium text-slate-200"
            >
              تأكيد الرمز السري
            </label>
            <input
              id="admin-confirm-passcode"
              type="password"
              value={confirmPasscode}
              onChange={(e) => setConfirmPasscode(e.target.value)}
              placeholder="أعد كتابة الرمز السري"
              autoComplete="new-password"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 py-2.5 px-4 bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            {submitting
              ? 'جاري التحقق...'
              : isSetupMode
                ? 'حفظ الرمز والدخول'
                : 'دخول لوحة المشرف'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="py-2.5 px-4 border border-slate-700 hover:bg-slate-800 text-slate-300 text-sm font-medium rounded-lg transition-colors"
          >
            رجوع
          </button>
        </div>
      </form>
    </div>
  );
}
