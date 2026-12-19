import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ban,
  CheckCircle2,
  FileCheck2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  approveAdminTeacher,
  deleteAdminTeacher,
  fetchAdminOverview,
  setAdminTeacherStatus,
  type AdminOverviewPayload,
  type AdminTeacherSummary,
} from '../utils/api';

interface AdminDashboardViewProps {
  token: string;
  onLogout: () => void;
  onTeachersChanged: () => void;
}

type TeacherFilter = 'all' | 'pending' | 'online' | 'disabled';

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'لا يوجد نشاط مسجل';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'الآن';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'منذ لحظات';
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  const days = Math.floor(hours / 24);
  return `منذ ${days} يوم`;
}

export function AdminDashboardView({
  token,
  onLogout,
  onTeachersChanged,
}: AdminDashboardViewProps) {
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<TeacherFilter>('all');
  const [busyTeacherId, setBusyTeacherId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const data = await fetchAdminOverview(token);
        setOverview(data);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'تعذر تحميل بيانات الإدارة.';
        if (message.includes('تسجيل الدخول')) {
          onLogout();
          return;
        }
        setError(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, onLogout]
  );

  useEffect(() => {
    void loadOverview(false);
    const interval = window.setInterval(() => {
      void loadOverview(true);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [loadOverview]);

  async function handleToggleDisabled(teacher: AdminTeacherSummary) {
    setBusyTeacherId(teacher.id);
    setError(null);
    try {
      await setAdminTeacherStatus(token, teacher.id, !teacher.isDisabled);
      await loadOverview(true);
      onTeachersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب.');
    } finally {
      setBusyTeacherId(null);
    }
  }

  async function handleApproveTeacher(teacherId: string) {
    setBusyTeacherId(teacherId);
    setError(null);
    try {
      await approveAdminTeacher(token, teacherId);
      await loadOverview(true);
      onTeachersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الموافقة على الأستاذ.');
    } finally {
      setBusyTeacherId(null);
    }
  }

  async function handleDeleteTeacher(teacherId: string) {
    setBusyTeacherId(teacherId);
    setError(null);
    try {
      await deleteAdminTeacher(token, teacherId);
      setConfirmDeleteId(null);
      await loadOverview(true);
      onTeachersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الأستاذ.');
    } finally {
      setBusyTeacherId(null);
    }
  }

  const filteredTeachers = useMemo(() => {
    if (!overview) return [];
    const query = searchQuery.trim().toLowerCase();
    return overview.teachers.filter((t) => {
      if (filter === 'pending' && !t.isPendingApproval) return false;
      if (filter === 'online' && !t.isOnlineNow) return false;
      if (filter === 'disabled' && !t.isDisabled) return false;
      if (!query) return true;
      return (
        t.teacherName.toLowerCase().includes(query) ||
        t.username.toLowerCase().includes(query) ||
        t.quizCode.toLowerCase().includes(query) ||
        t.quizTitle.toLowerCase().includes(query)
      );
    });
  }, [overview, searchQuery, filter]);

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-300">
        جاري تحميل لوحة المشرف العام...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-3">
        <p className="text-sm text-red-400">{error || 'تعذر تحميل بيانات الإدارة.'}</p>
        <button
          type="button"
          onClick={() => void loadOverview(false)}
          className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold rounded-lg"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const { stats, activeStudents } = overview;

  return (
    <section className="space-y-6" data-testid="admin-dashboard">
      {/* Header Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-amber-400" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
              لوحة المشرف العام (إدارة الموقع)
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              متابعة الطلاب والمدرسين النشطين، والتحكم في حسابات الأساتذة المسجلين.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-700 rounded-lg text-xs sm:text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-700 rounded-lg text-xs sm:text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>تسجيل خروج</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 bg-red-950/60 border border-red-800/80 text-red-200 rounded-lg p-3.5 text-xs sm:text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>الطلاب النشطون الآن</span>
            <Activity className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-emerald-400">
            {stats.activeStudentsNow}
          </p>
          <p className="text-xs text-slate-500">يؤدون اختباراً حالياً (آخر 3 دقائق)</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>المدرسون النشطون الآن</span>
            <Activity className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-sky-400">
            {stats.activeTeachersNow}
          </p>
          <p className="text-xs text-slate-500">متصلون في لوحة الأستاذ (آخر 5 دقائق)</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>المدرسون المسجلون</span>
            <Users className="w-4 h-4 text-amber-400" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-100">
            {stats.totalTeachers}
          </p>
          <p className="text-xs text-slate-500">
            مفعّل: {stats.enabledTeachers} · موقوف: {stats.disabledTeachers}
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>إجمالي الامتحانات المُسلّمة</span>
            <FileCheck2 className="w-4 h-4 text-purple-400" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono-num text-slate-100">
            {stats.totalSubmissions}
          </p>
          <p className="text-xs text-slate-500">إجمالي الأسئلة: {stats.totalQuestions}</p>
        </div>
      </div>

      {/* Active Students Currently Taking Exams */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-100">
            الطلاب النشطون حالياً ({activeStudents.length})
          </h2>
          <span className="text-xs text-slate-400">يتحدث تلقائياً كل 15 ثانية</span>
        </div>

        {activeStudents.length === 0 ? (
          <p className="text-xs sm:text-sm text-slate-400 py-2">
            لا يوجد طلاب يؤدون اختبارات في هذه اللحظة.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeStudents.map((st) => (
              <div
                key={st.sessionId}
                className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{st.studentName}</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    يمتحن الآن
                  </span>
                </div>
                <p className="text-slate-400">
                  {st.grade} ({st.section})
                </p>
                <p className="text-slate-400">
                  الأستاذ: <span className="text-slate-200">{st.teacherName}</span> · كود:{' '}
                  <span className="font-mono-num text-sky-400">{st.quizCode}</span>
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Teachers Management Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base sm:text-lg font-bold text-slate-100">
            إدارة الأساتذة المسجلين ({filteredTeachers.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالاسم أو الكود..."
                className="pr-9 pl-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-wrap items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
              {(
                [
                  ['all', 'الكل'],
                  ['pending', `بانتظار الموافقة${stats.pendingTeachers > 0 ? ` (${stats.pendingTeachers})` : ''}`],
                  ['online', 'النشطون الآن'],
                  ['disabled', 'الموقوفون'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    filter === key
                      ? 'bg-amber-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {stats.pendingTeachers > 0 && filter !== 'pending' && (
          <div className="bg-amber-950/40 border border-amber-700/60 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-amber-200">
            <span>
              يوجد <strong>{stats.pendingTeachers}</strong> طلب تسجيل أستاذ جديد بانتظار موافقتك قبل
              دخولهم.
            </span>
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
            >
              عرض الطلبات
            </button>
          </div>
        )}

        {filteredTeachers.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">
            لا توجد حسابات مطابقة للبحث الحالي.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredTeachers.map((teacher) => {
              const isBusy = busyTeacherId === teacher.id;
              const isConfirmingDelete = confirmDeleteId === teacher.id;

              return (
                <div
                  key={teacher.id}
                  className={`bg-slate-950 border rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                    teacher.isDisabled ? 'border-red-900/60 opacity-85' : 'border-slate-800'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-slate-100">
                        {teacher.teacherName}
                      </h3>
                      <span className="text-xs font-mono-num text-slate-400">
                        @{teacher.username}
                      </span>
                      <span className="text-xs font-mono-num px-2 py-0.5 rounded bg-sky-950/60 border border-sky-800/60 text-sky-300">
                        كود: {teacher.quizCode}
                      </span>
                      {teacher.isDefault && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                          الافتراضي
                        </span>
                      )}
                      {teacher.isPendingApproval ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          بانتظار الموافقة
                        </span>
                      ) : teacher.isDisabled ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30">
                          موقوف عن الدخول
                        </span>
                      ) : teacher.isOnlineNow ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          نشط الآن
                        </span>
                      ) : (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                          غير متصل حالياً
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span>الاختبار: {teacher.quizTitle}</span>
                      <span>حالة الاختبار: {teacher.quizIsActive ? 'مفتوح' : 'متوقف'}</span>
                      <span>الأسئلة: {teacher.questionCount}</span>
                      <span>النتائج المسجلة: {teacher.submissionCount}</span>
                      <span>الطلاب النشطون الآن: {teacher.activeStudentsCount}</span>
                      <span>آخر نشاط: {formatRelativeTime(teacher.lastActiveAt)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {teacher.isPendingApproval ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApproveTeacher(teacher.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>الموافقة وتفعيل الحساب</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleDisabled(teacher)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                          teacher.isDisabled
                            ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-600/40 hover:bg-emerald-600/30'
                            : 'bg-amber-600/15 text-amber-300 border border-amber-600/40 hover:bg-amber-600/25'
                        }`}
                      >
                        {teacher.isDisabled ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>إعادة التفعيل</span>
                          </>
                        ) : (
                          <>
                            <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>إيقاف الدخول</span>
                          </>
                        )}
                      </button>
                    )}

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteTeacher(teacher.id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-500 text-white disabled:opacity-50"
                        >
                          {isBusy ? 'جاري الحذف...' : 'تأكيد الحذف'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-700 text-slate-300 hover:bg-slate-800"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(teacher.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600/15 text-red-300 border border-red-600/40 hover:bg-red-600/25 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>حذف الأستاذ</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
