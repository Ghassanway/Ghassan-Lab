export const STUDENT_ACTIVE_WINDOW_MS = 3 * 60 * 1000;
export const TEACHER_ACTIVE_WINDOW_MS = 5 * 60 * 1000;

export interface ActiveStudentEntry {
  sessionId: string;
  teacherId: string;
  quizCode: string;
  studentName: string;
  grade: string;
  section: string;
  startedAt: number;
  lastSeenAt: number;
}

interface ActiveTeacherEntry {
  teacherId: string;
  lastSeenAt: number;
}

const activeStudents = new Map<string, ActiveStudentEntry>();
const activeTeachers = new Map<string, ActiveTeacherEntry>();

export function pruneStaleActivity(now = Date.now()): void {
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

export function touchStudentActivity(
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

export function clearStudentActivity(sessionId?: string | null): void {
  if (!sessionId) return;
  activeStudents.delete(sessionId);
}

export function clearTeacherStudents(teacherId: string): void {
  for (const [sessionId, entry] of activeStudents.entries()) {
    if (entry.teacherId === teacherId) {
      activeStudents.delete(sessionId);
    }
  }
}

export function touchTeacherActivity(teacherId: string, now = Date.now()): void {
  pruneStaleActivity(now);
  activeTeachers.set(teacherId, { teacherId, lastSeenAt: now });
}

export function removeTeacherActivity(teacherId: string): void {
  activeTeachers.delete(teacherId);
  clearTeacherStudents(teacherId);
}

export function getActiveStudentsSnapshot(now = Date.now()): ActiveStudentEntry[] {
  pruneStaleActivity(now);
  return Array.from(activeStudents.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

export function getActiveTeacherLastSeenMap(now = Date.now()): Map<string, number> {
  pruneStaleActivity(now);
  const map = new Map<string, number>();
  for (const [teacherId, entry] of activeTeachers.entries()) {
    map.set(teacherId, entry.lastSeenAt);
  }
  return map;
}

export function resetActivityForTests(): void {
  activeStudents.clear();
  activeTeachers.clear();
}
