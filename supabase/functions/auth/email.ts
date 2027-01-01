import { EMAIL_FROM, FRONTEND_URL, SMTP_HOST, SMTP_PASS, SMTP_PORT, SMTP_SENDER_NAME, SMTP_USER, supabase } from './runtime.ts'
import { EMAIL_TOKEN_TTL_MS, emailPattern, randomHex, sha256Hex, throttleClear, throttleHit, throttleKey, throttleUndo } from './identity.ts'

// ---------------------------------------------------------------------------
// Email delivery via SMTP (Zoho)
// ---------------------------------------------------------------------------

interface SmtpResult {
  code: number
  text: string
}

/** Minimal SMTP client for sending one message over implicit-TLS (465). */
async function smtpSend(to: string, subject: string, html: string, text: string): Promise<void> {
  if (!SMTP_PASS) throw new Error('SMTP_PASS is not configured')

  const conn = await Deno.connectTls({ hostname: SMTP_HOST, port: SMTP_PORT })
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  let buffer = new Uint8Array(0)
  const readLine = async (): Promise<SmtpResult> => {
    while (true) {
      const idx = buffer.indexOf(0x0a)
      if (idx !== -1) {
        const line = decoder.decode(buffer.slice(0, idx + 1)).replace(/\r?\n$/, '')
        buffer = buffer.slice(idx + 1)
        return { code: parseInt(line.slice(0, 3), 10), text: line }
      }
      const chunk = new Uint8Array(1024)
      const n = await conn.read(chunk)
      if (n === null) throw new Error('SMTP connection closed unexpectedly')
      const next = new Uint8Array(buffer.length + n)
      next.set(buffer)
      next.set(chunk.subarray(0, n), buffer.length)
      buffer = next
    }
  }

  const readReply = async (): Promise<SmtpResult> => {
    let last: SmtpResult | null = null
    while (true) {
      const line = await readLine()
      last = line
      // "250-" is a continuation line; the response ends when the 4th char is a space.
      if (line.text.length < 4 || line.text[3] !== '-') break
    }
    return last!
  }

  const cmd = async (line: string): Promise<SmtpResult> => {
    await conn.write(encoder.encode(line + '\r\n'))
    return readReply()
  }

  const greet = await readReply()
  if (greet.code >= 400) throw new Error('SMTP greeting failed: ' + greet.text)

  const ehlo = await cmd('EHLO hamaacademy.com')
  if (ehlo.code >= 400) throw new Error('EHLO failed: ' + ehlo.text)

  const auth = await cmd(`AUTH LOGIN ${btoa(SMTP_USER)}`)
  if (auth.code !== 334) throw new Error('AUTH LOGIN failed: ' + auth.text)
  const authPass = await cmd(btoa(SMTP_PASS))
  if (authPass.code !== 235) throw new Error('AUTH failed: ' + authPass.text)

  const from = await cmd(`MAIL FROM:<${SMTP_USER}>`)
  if (from.code >= 400) throw new Error('MAIL FROM failed: ' + from.text)

  const rcpt = await cmd(`RCPT TO:<${to}>`)
  if (rcpt.code >= 400) throw new Error('RCPT TO failed: ' + rcpt.text)

  const data = await cmd('DATA')
  if (data.code !== 354) throw new Error('DATA failed: ' + data.text)

  const fromAddr = `${SMTP_SENDER_NAME.replace(/[<>]/g, '')} <${SMTP_USER}>`
  const boundary = `hama-${randomHex(12)}`
  const message = [
    `From: ${fromAddr}`,
    `To: <${to}>`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomHex(16)}@hamaacademy.com>`,
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 7bit',
    '',
    text,
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 7bit',
    '',
    html,
    `--${boundary}--`,
    ''
  ].join('\r\n')

  const wire = message.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..')
  await conn.write(encoder.encode(wire + '\r\n.\r\n'))
  const end = await readLine()
  if (end.code >= 400) throw new Error('Message rejected: ' + end.text)

  try { await cmd('QUIT') } catch { /* ignore */ }
  conn.close()
}

function resendApiKey(): string {
  return Deno.env.get('RESEND_API_KEY') ?? ''
}

/** Resend HTTP API is preferred when configured; SMTP remains the fallback. */
async function resendSend(apiKey: string, to: string, subject: string, html: string, text: string): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, html, text })
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Resend delivery failed (${response.status}): ${detail.slice(0, 300)}`)
  }
}

function emailShell(
  heading: string,
  bodyHtml: string,
  buttonLabel: string,
  buttonUrl: string,
  noteHtml: string
): { html: string; text: string } {
  const html = `<!DOCTYPE html>
<html lang="en"><body style="margin:0;padding:0;background:#F2EDDF">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2EDDF;padding:24px 0">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFCF4;border-radius:14px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;border:1px solid #D8D2C1">
<tr><td style="background:#0F2D23;padding:24px 32px;border-bottom:3px solid #F8B800">
<span style="color:#FFFCF4;font-size:22px;font-weight:bold">HamaAcademy</span>
</td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 16px;font-size:20px;color:#0F2D23">${heading}</h1>
<p style="margin:0 0 16px;color:#3D5B4E;font-size:14px;line-height:1.6">${bodyHtml}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td style="border-radius:8px;background:#007A4E">
<a href="${buttonUrl}" style="display:inline-block;padding:12px 28px;color:#FFFFFF;font-size:14px;font-weight:bold;text-decoration:none">${buttonLabel}</a>
</td></tr></table>
<p style="margin:0;color:#5F7569;font-size:12px;line-height:1.6">${noteHtml}</p>
</td></tr>
<tr><td style="background:#0F2D23;padding:20px 32px;text-align:center;color:#C7D8CE;font-size:12px;line-height:1.6">
&copy; 2026 HamaAcademy &middot; Learn skills that take you further<br/>
<a href="https://www.hamaacademy.com" style="color:#F8B800;text-decoration:none">Visit our website</a>
</td></tr>
</table>
</td></tr></table></body></html>`
  const text = [heading, '', bodyHtml, '', `${buttonLabel}: ${buttonUrl}`, '', noteHtml, '', 'HamaAcademy', 'https://www.hamaacademy.com'].join('\n')
  return { html, text }
}

type EmailKind = 'signup' | 'recovery' | 'setup' | 'change'

function buildEmail(kind: EmailKind, link: string): { subject: string; html: string; text: string } {
  const compose = (subject: string, heading: string, body: string, label: string, note: string) => ({
    subject,
    ...emailShell(heading, body, label, link, note)
  })
  if (kind === 'signup') {
    return compose(
      'Confirm your email to activate your Hama Academy account',
      'Welcome to Hama Academy',
      'Thanks for signing up. Please confirm your email address to activate your account and start learning.',
      'Confirm email address',
      'This link expires in 24 hours. If you didn\'t create a Hama Academy account, you can safely ignore this email.'
    )
  }
  if (kind === 'setup') {
    return compose(
      'Set your password for Hama Academy',
      'Your instructor account is ready',
      'An administrator has set you up as an instructor at Hama Academy. Choose a password to sign in and start building courses.',
      'Set your password',
      'This link expires in 24 hours. After that, use "Forgot password" on the sign-in page to get a new one.'
    )
  }
  if (kind === 'change') {
    return compose(
      'Confirm your new email for Hama Academy',
      'Confirm your new email',
      'A Hama Academy account asked to use this address. Confirm it to finish the change. Until then the account keeps its current email.',
      'Confirm new email',
      'This link expires in 24 hours. If you didn\'t request this, ignore this email and nothing will change.'
    )
  }
  return compose(
    'Reset your Hama Academy password',
    'Reset your password',
    'We received a request to reset the password for your Hama Academy account. Click below to choose a new one.',
    'Reset password',
    'This link expires in 24 hours. If you didn\'t request this, you can safely ignore this email.'
  )
}

/**
 * Store a fresh token on the account and email its link. signup and change share
 * the confirmation token (/verify-email); recovery and setup the reset token
 * (/reset-password). A 'change' goes to newEmail, which becomes the account's
 * address only once verified.
 */
export async function generateAndEmailLink(kind: Exclude<EmailKind, 'change'>, email: string): Promise<void>
export async function generateAndEmailLink(kind: 'change', email: string, newEmail: string): Promise<void>
export async function generateAndEmailLink(kind: EmailKind, email: string, newEmail?: string): Promise<void> {
  const rawToken = randomHex(32)
  const tokenHash = await sha256Hex(rawToken)
  const expiresAt = new Date(Date.now() + EMAIL_TOKEN_TTL_MS).toISOString()
  const verifies = kind === 'signup' || kind === 'change'

  const { data: previous, error: readError } = await supabase.from('profiles')
    .select('id, confirmation_token_hash, confirmation_token_expires_at, pending_email, reset_token_hash, reset_token_expires_at')
    .ilike('email', emailPattern(email)).limit(1).maybeSingle()
  if (readError) throw new Error('Failed to store email token: ' + readError.message)
  if (!previous) return

  const patch = verifies
    ? { confirmation_token_hash: tokenHash, confirmation_token_expires_at: expiresAt, pending_email: newEmail ?? null }
    : { reset_token_hash: tokenHash, reset_token_expires_at: expiresAt }
  const { data, error } = await supabase.from('profiles').update(patch).eq('id', previous.id).select('id').maybeSingle()
  if (error) throw new Error('Failed to store email token: ' + error.message)
  if (!data) return

  const link = `${FRONTEND_URL}/${verifies ? 'verify-email' : 'reset-password'}?token=${encodeURIComponent(rawToken)}`
  const mail = buildEmail(kind, link)
  try {
    const apiKey = resendApiKey()
    if (apiKey) await resendSend(apiKey, newEmail ?? email, mail.subject, mail.html, mail.text)
    else await smtpSend(newEmail ?? email, mail.subject, mail.html, mail.text)
  } catch (sendError) {
    const restore = verifies
      ? {
          confirmation_token_hash: previous.confirmation_token_hash ?? null,
          confirmation_token_expires_at: previous.confirmation_token_expires_at ?? null,
          pending_email: previous.pending_email ?? null
        }
      : {
          reset_token_hash: previous.reset_token_hash ?? null,
          reset_token_expires_at: previous.reset_token_expires_at ?? null
        }
    const { error: restoreError } = await supabase.from('profiles')
      .update(restore)
      .eq('id', previous.id)
      .eq(verifies ? 'confirmation_token_hash' : 'reset_token_hash', tokenHash)
    if (restoreError) console.error('[EMAIL_TOKEN_RESTORE_FAILED]', restoreError.message)
    throw sendError
  }
}

function mailKeys(kind: EmailKind, to: string): Promise<string[]> {
  return Promise.all([throttleKey(`mail-recent:${kind}`, to), throttleKey(`mail-hour:${kind}`, to)])
}

/** Once a link has been used its owner may need another straight away. */
export async function clearMailCooldown(kind: EmailKind, to: string): Promise<void> {
  await throttleClear(...await mailKeys(kind, to))
}

/**
 * Same, but at most once per address every 2 minutes and 5 times an hour. When
 * over, nothing is sent and the token already emailed keeps working. Returns
 * whether it went ahead; callers decide if the user may know.
 */
export async function emailLinkWithCooldown(kind: 'signup' | 'recovery', email: string): Promise<boolean>
export async function emailLinkWithCooldown(kind: 'change', email: string, newEmail: string): Promise<boolean>
export async function emailLinkWithCooldown(kind: EmailKind, email: string, newEmail?: string): Promise<boolean> {
  const [recent, hour] = await mailKeys(kind, newEmail ?? email)
  if ((await throttleHit(recent, 120)).hits > 1) return false
  if ((await throttleHit(hour, 3600)).hits > 5) return false
  try {
    if (kind === 'change') await generateAndEmailLink(kind, email, newEmail!)
    else await generateAndEmailLink(kind, email)
    return true
  } catch (e) {
    // Nothing was delivered: allow an immediate retry, and keep it off the hourly count.
    await Promise.all([throttleClear(recent), throttleUndo(hour)])
    throw e
  }
}
