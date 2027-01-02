import { errorResponse, supabase } from './runtime.ts'

// ---------------------------------------------------------------------------
// Custom auth (no GoTrue): password hashing, session & email tokens
// ---------------------------------------------------------------------------

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const EMAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000

function toB64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

function fromB64(b64: string): Uint8Array {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export function randomHex(bytes = 32): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes))
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const PASSWORD_ITERATIONS = 600_000

export async function hashPassword(password: string): Promise<string> {
  const iterations = PASSWORD_ITERATIONS
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256)
  return `pbkdf2$${iterations}$${toB64(salt)}$${toB64(new Uint8Array(bits))}`
}

export function passwordNeedsRehash(stored: string): boolean {
  const [scheme, iterStr] = stored.split('$')
  if (scheme !== 'pbkdf2' || !iterStr) return false
  const iterations = parseInt(iterStr, 10)
  return Number.isInteger(iterations) && iterations > 0 && iterations < PASSWORD_ITERATIONS
}

const DUMMY_PASSWORD_HASH = 'pbkdf2$600000$qyyZsTZSLc+1b05Rew4e/w==$XYcW9AzZR3vDTPFj02z6Vqw7DNfPMdTBmlihBbc8hgI='

export async function burnPasswordCheck(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_PASSWORD_HASH)
}

/** For accounts whose owner has yet to choose a password: verifyPassword rejects every input. */
export function unusablePassword(): string {
  return 'unusable$' + randomHex(32)
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored) return false
  const [scheme, iterStr, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'pbkdf2' || !iterStr || !saltB64 || !hashB64) return false
  const iterations = parseInt(iterStr, 10)
  if (!Number.isInteger(iterations) || iterations < 1) return false
  const salt = new Uint8Array(fromB64(saltB64))
  const expected = fromB64(hashB64)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, expected.byteLength * 8)
  const actual = new Uint8Array(bits)
  if (actual.byteLength !== expected.byteLength) return false
  let diff = 0
  for (let i = 0; i < actual.byteLength; i++) diff |= actual[i] ^ expected[i]
  return diff === 0
}

export async function createSession(req: Request, userId: string): Promise<string> {
  const token = randomHex(32)
  const tokenHash = await sha256Hex(token)
  const ua = (req.headers.get('user-agent') ?? '').slice(0, 300)
  const ip = (req.headers.get('x-forwarded-for')?.split(',')[0] ?? req.headers.get('cf-connecting-ip') ?? '').trim().slice(0, 64)
  await supabase.from('user_sessions').insert({
    user_id: userId,
    token_hash: tokenHash,
    user_agent: ua,
    ip,
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString()
  })
  return token
}

export async function currentSessionHash(req: Request): Promise<string | null> {
  const token = bearerToken(req)
  if (!token) return null
  return sha256Hex(token)
}

export function emailPattern(email: string): string {
  return email.toLowerCase().replace(/[\\%_]/g, '\\$&').replaceAll('*', '_')
}

export async function findProfileByEmail(email: string): Promise<ProfileRow | null> {
  const normalized = email.toLowerCase()
  const { data } = await supabase.from('profiles').select('*').eq('email', normalized).maybeSingle()
  if (data) return data as ProfileRow
  const { data: legacy } = await supabase.from('profiles').select('*').ilike('email', emailPattern(normalized)).limit(1).maybeSingle()
  return (legacy as ProfileRow | null) ?? null
}

type Role = 'student' | 'instructor' | 'admin' | 'support'

export interface ProfileRow {
  age_group?: 'adult' | 'child' | null
  last_activity?: string | null
  id: string
  name: string
  email: string
  role: Role
  avatar: string | null
  title: string | null
  bio: string | null
  skills: string[] | null
  headline: string | null
  website: string | null
  student_count: number
  course_count: number
  rating: number
  is_active: boolean
  joined_at: string
  password_hash?: string
  email_confirmed?: boolean
  confirmation_token_hash?: string | null
  confirmation_token_expires_at?: string | null
  pending_email?: string | null
  reset_token_hash?: string | null
  reset_token_expires_at?: string | null
  last_sign_in_at?: string | null
}

export function mapProfile(p: ProfileRow) {
  return {
    id: p.id,
    name: p.name,
    email: p.email,
    role: p.role,
    avatar: p.avatar ?? undefined,
    title: p.title ?? undefined,
    bio: p.bio ?? undefined,
    skills: p.skills ?? [],
    headline: p.headline ?? undefined,
    website: p.website ?? undefined,
    studentCount: p.student_count,
    courseCount: p.course_count,
    rating: p.rating,
    isActive: p.is_active,
    joinedAt: p.joined_at
  }
}

export async function getProfile(id: string): Promise<ProfileRow | null> {
  const { data } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle().throwOnError()
  return (data as ProfileRow | null) ?? null
}

export function bearerToken(req: Request): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')
  return match ? match[1] : null
}

export async function authUser(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = bearerToken(req)
  if (!token) return null
  const tokenHash = await sha256Hex(token)
  const { data, error } = await supabase
    .from('user_sessions')
    .select('user_id, expires_at, is_revoked, last_seen_at')
    .eq('token_hash', tokenHash)
    .eq('is_revoked', false)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) return null
  const profile = await getProfile(data.user_id)
  if (!profile?.is_active) return null
  const path = new URL(req.url).pathname.replace(/\/+$/, '').split('/auth/').pop()!
  if (profile.age_group === 'child' && ((req.method === 'POST' && path.endsWith('/me/courses')) || /^(checkout|me\/(messages|forum|email|teaching)|profile|courses\/media|admin)(\/|$)/.test(path.replace(/^\//,'')))) {
    throw errorResponse(403, 'This feature is unavailable for supervised learners.')
  }
  if (!data.last_seen_at || Date.parse(data.last_seen_at) < Date.now() - 3600000) {
    await supabase.from('user_sessions').update({ last_seen_at: new Date().toISOString() }).eq('token_hash', tokenHash).throwOnError()
  }
  return { id: profile.id, email: profile.email }
}

export function isEmail(v: unknown): v is string {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

// ---------------------------------------------------------------------------
// Admin user management
// ---------------------------------------------------------------------------

export async function requireAdmin(req: Request): Promise<{ profile: ProfileRow } | Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')
  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(401, 'No profile found for this account.')
  if (profile.role !== 'admin') return errorResponse(403, 'Admin access required.')
  return { profile }
}

export async function requireUser(req: Request): Promise<{ profile: ProfileRow } | Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')
  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(401, 'No profile found for this account.')
  return { profile }
}

// ---------------------------------------------------------------------------
// Rate limiting (shared across function instances through auth_throttle)
// ---------------------------------------------------------------------------

export function throttleKey(kind: string, ...parts: string[]): Promise<string> {
  return sha256Hex([kind, ...parts].join('\n').toLowerCase())
}

/** Counts a hit. If the counter is unavailable, requests are let through: sign-in must not depend on it. */
export async function throttleHit(key: string, windowSeconds: number): Promise<{ hits: number; retryAfter: number }> {
  const { data, error } = await supabase.rpc('throttle_hit', { p_key: key, p_window_seconds: windowSeconds })
  if (error) {
    console.error('[THROTTLE_UNAVAILABLE]', error.message)
    return { hits: 0, retryAfter: 0 }
  }
  return { hits: data.hits, retryAfter: data.retry_after }
}

/** Take back one hit, for work that was counted but did not happen. */
export async function throttleUndo(key: string): Promise<void> {
  const { error } = await supabase.rpc('throttle_undo', { p_key: key })
  if (error) console.error('[THROTTLE_UNAVAILABLE]', error.message)
}

export async function throttleClear(...keys: string[]): Promise<void> {
  const { error } = await supabase.from('auth_throttle').delete().in('key', keys)
  if (error) console.error('[THROTTLE_UNAVAILABLE]', error.message)
}
