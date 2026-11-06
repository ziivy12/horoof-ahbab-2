import {createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, length: number, options: object) => Promise<Buffer>;

export class HttpError extends Error {
  constructor(public status: number, message: string, public errors?: string[]) {super(message);}
}
export const newToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// No I/O/0/1 so a host can read this key aloud or copy it from a screen without confusion.
const HOST_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newHostKey(length = 8): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, byte => HOST_KEY_ALPHABET[byte % HOST_KEY_ALPHABET.length]).join('');
}
export function safeEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest(), right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16), N = 2 ** 15, r = 8, p = 1;
  const derived = await scrypt(password, salt, 32, {N, r, p, maxmem: 128 * N * r * 2});
  return ['scrypt', N, r, p, salt.toString('base64url'), derived.toString('base64url')].join('$');
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const derived = await scrypt(password, Buffer.from(salt, 'base64url'), expected.length, {N: +N, r: +r, p: +p, maxmem: 128 * +N * +r * 2});
  return timingSafeEqual(derived, expected);
}

const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('base64url');
export function issueAdminToken(secret: string, ttlMs = 8 * 3600_000, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({role: 'admin', exp: now + ttlMs})).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}
export function verifyAdminToken(token: string | undefined, secret: string, now = Date.now()): boolean {
  if (!token) return false;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined || !safeEqual(signature, sign(payload, secret))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.role === 'admin' && typeof data.exp === 'number' && data.exp > now;
  } catch {return false;}
}
