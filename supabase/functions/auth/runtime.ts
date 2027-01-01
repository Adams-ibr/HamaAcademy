import { createClient } from 'jsr:@supabase/supabase-js@2'
import { ipBucket } from './rules.ts'

export const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
export const FRONTEND_URL = (Deno.env.get('FRONTEND_URL') ?? 'https://www.hamaacademy.com').replace(/\/+$/, '')
export const PAYSTACK_SECRET_KEY = Deno.env.get('PAYSTACK_SECRET_KEY') ?? ''
export const PAYSTACK_PUBLIC_KEY = Deno.env.get('PAYSTACK_PUBLIC_KEY') ?? ''
export const PAYSTACK_API = 'https://api.paystack.co'

export const SMTP_HOST = Deno.env.get('SMTP_HOST') ?? 'smtp.zoho.com'
export const SMTP_PORT = Number(Deno.env.get('SMTP_PORT') ?? 465)
export const SMTP_USER = Deno.env.get('SMTP_USER') ?? 'info@hamaacademy.com'
export const SMTP_PASS = Deno.env.get('SMTP_PASS') ?? ''
export const SMTP_SENDER_NAME = Deno.env.get('SMTP_SENDER_NAME') ?? 'Hama Academy'
export const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? ''
export const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'Hama Academy <noreply@notify.hamaacademy.com>'

export function relation<T>(row: T | T[] | null | undefined) {
  return Array.isArray(row) ? row[0] : row
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set')
}

export const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
})

// ---------------------------------------------------------------------------
// CORS / helpers
// ---------------------------------------------------------------------------

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? FRONTEND_URL)
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean)

export function corsOrigin(req: Request): string {
  const origin = req.headers.get('origin')?.replace(/\/+$/, '')
  return origin && allowedOrigins.includes(origin) ? origin : FRONTEND_URL
}

export const corsHeaders = {
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Max-Age': '86400'
}

export function requestCorsHeaders(req: Request): Headers {
  const origin = req.headers.get('origin')?.replace(/\/+$/, '')
  const headers = new Headers(corsHeaders)
  if (origin && allowedOrigins.includes(origin)) headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Vary', 'Origin')
  return headers
}

export function json(body: unknown, status = 200): Response {
  // Origin is selected per request; never grant browser access to every site.
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Access-Control-Allow-Origin': FRONTEND_URL, 'Vary': 'Origin', 'Content-Type': 'application/json' }
  })
}

export function errorResponse(status: number, message: string): Response {
  return json({ error: message }, status)
}

/** A failure the client cannot act on: log the detail, return a generic message and a short code. */
export function failure(status: number, code: string, message: string, detail: unknown): Response {
  const e = detail as { message?: string; code?: string } | null
  console.error(`[${code}]`, e?.code ?? '', e?.message ?? detail)
  return json({ error: message, code }, status)
}

export function tooManyRequests(retryAfter: number): Response {
  const response = json({
    error: `Too many attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`, code: 'RATE_LIMITED', retryAfter
  }, 429)
  response.headers.set('Retry-After', String(retryAfter))
  return response
}

/**
 * Address to rate-limit by, or null when no header holds one.
 *
 * Browsers and the mobile app arrive as client -> Vercel rewrite -> Supabase.
 * Vercel documents that it overwrites X-Forwarded-For with the client's address.
 * We assume, and must confirm on the deployed function, that Supabase appends to
 * it rather than replacing it, so the client is the first valid entry. The last
 * entry and cf-connecting-ip would name Vercel's shared egress; they are only a
 * fallback, so that sending a malformed header does not switch the limits off.
 *
 * TODO(deploy check, required): sign in once through the site and once directly at
 * the function URL with a forged X-Forwarded-For, then compare user_sessions.ip.
 * Site sign-ins must show the visitor's address, not Vercel's (else visitors share
 * one limit); if the forged value is stored, direct callers can evade IP limits.
 *
 * The function URL is also public, and a direct caller may be able to invent the
 * first entry. So IP limits raise the cost of abuse but are not a hard barrier.
 */
export function clientIp(req: Request): string | null {
  const candidates = [
    ...(req.headers.get('x-forwarded-for') ?? '').split(','),
    req.headers.get('cf-connecting-ip') ?? '',
    req.headers.get('x-real-ip') ?? ''
  ]
  for (const candidate of candidates) {
    const bucket = ipBucket(candidate)
    if (bucket) return bucket
  }
  return null
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}
