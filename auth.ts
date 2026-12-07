import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export interface AuthenticatedRequest extends Request {
  teacherId?: string;
}

export function getEnvTeacherPasscode(): string {
  return process.env.TEACHER_PASSCODE?.trim() || '';
}

export function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;

  const derived = crypto.scryptSync(passcode, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function verifyPlainPasscode(input: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(input).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function createSignedSessionToken(claims: Record<string, unknown>): string {
  const payload = Buffer.from(
    JSON.stringify({
      ...claims,
      exp: Date.now() + TOKEN_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');

  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  return `${payload}.${signature}`;
}

function verifySignedSessionToken<T extends { role?: string; exp?: number }>(
  authHeader: string | undefined,
  expectedRole: 'teacher' | 'admin'
): T | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const bufA = Buffer.from(sigB64);
  const bufB = Buffer.from(expectedSig);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8')
    ) as T;

    if (
      decoded.role === expectedRole &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    ) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

export function createTeacherSessionToken(teacherId: string): string {
  return createSignedSessionToken({ role: 'teacher', teacherId });
}

export function verifyTeacherSessionToken(authHeader?: string): { teacherId: string } | null {
  const decoded = verifySignedSessionToken<{
    role?: string;
    teacherId?: string;
    exp?: number;
  }>(authHeader, 'teacher');

  if (decoded && typeof decoded.teacherId === 'string' && decoded.teacherId.length > 0) {
    return { teacherId: decoded.teacherId };
  }
  return null;
}

export function createAdminSessionToken(): string {
  return createSignedSessionToken({ role: 'admin' });
}

export function verifyAdminSessionToken(authHeader?: string): boolean {
  return verifySignedSessionToken(authHeader, 'admin') !== null;
}

export function requireTeacherAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const session = verifyTeacherSessionToken(req.headers.authorization);
  if (!session) {
    res.status(401).json({ error: 'يجب تسجيل الدخول بحساب الأستاذ للمتابعة.' });
    return;
  }
  req.teacherId = session.teacherId;
  next();
}

export function requireAdminAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!verifyAdminSessionToken(req.headers.authorization)) {
    res.status(401).json({ error: 'يجب تسجيل الدخول بحساب المشرف العام للمتابعة.' });
    return;
  }
  next();
}
