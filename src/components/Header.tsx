interface HeaderProps {
  activeArea: 'student' | 'teacher';
  quizInProgress: boolean;
  onNavigate: (area: 'student' | 'teacher') => void;
}

export function Header({ activeArea, quizInProgress, onNavigate }: HeaderProps) {
  return (
    <header className="sticky top-0 z-20 bg-slate-900/95 backdrop-blur border-b border-slate-800">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            if (!quizInProgress) onNavigate('student');
          }}
          disabled={quizInProgress}
          className="text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 rounded-md disabled:cursor-default"
        >
          امتحان يومي
        </button>

        {!quizInProgress ? (
          <nav aria-label="التنقل الرئيسي" className="flex items-center gap-6 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('student')}
              className={`text-sm font-medium whitespace-nowrap shrink-0 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 rounded ${
                activeArea === 'student'
                  ? 'text-sky-400 border-b-2 border-sky-400'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              صفحة الطالب
            </button>
            <button
              type="button"
              onClick={() => onNavigate('teacher')}
              className={`px-4 py-1.5 text-sm font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                activeArea === 'teacher'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-800 text-slate-100 border border-slate-700 hover:bg-slate-700'
              }`}
            >
              لوحة الأستاذ
            </button>
          </nav>
        ) : (
          <div className="text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
            اختبار جارٍ الآن
          </div>
        )}
      </div>
    </header>
  );
}
