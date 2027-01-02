import { SUPABASE_URL, clientIp, corsHeaders, errorResponse, failure, json, readBody, supabase, tooManyRequests } from './runtime.ts'
import {
  authUser,
  bearerToken,
  burnPasswordCheck,
  createSession,
  currentSessionHash,
  findProfileByEmail,
  getProfile,
  hashPassword,
  isEmail,
  mapProfile,
  passwordNeedsRehash,
  sha256Hex,
  throttleClear,
  throttleHit,
  throttleKey,
  throttleUndo,
  verifyPassword
} from './identity.ts'
import { clearMailCooldown, emailLinkWithCooldown } from './email.ts'
import { ownsCourses } from './users.ts'
import {
  MAX_AVATAR_BASE64,
  MAX_AVATAR_BYTES,
  avatarFormatMatches,
  removeAvatarObject
} from './media.ts'

const LOGIN_WINDOW_S = 15 * 60
const LOGIN_FAILURES = 10
const LOGIN_IP_FAILURES = 50
const SLOW_AFTER_FAILURES = 20
const FORGOT_PER_IP = 20
const REGISTRATIONS_PER_HOUR = 60 // generous: classrooms and mobile carriers share addresses

/**
 * Guards a password check. The attempt is counted first, so parallel guesses
 * cannot outrun the limit, and forgotten unless the password proves wrong.
 * Blocking is per IP + email, so guessing from elsewhere never locks the owner
 * out; many failures on one email from anywhere only slow it down.
 */
async function guardPassword(req: Request, email: string): Promise<{ blocked?: Response; forget: () => Promise<void> }> {
  const ip = clientIp(req)
  const perEmail = await throttleKey('login-email', email)
  const keys = [perEmail]
  const ipKey = ip ? await throttleKey('login-ip', ip) : null
  if (ip) {
    const pair = await throttleKey('login', ip, email)
    const { hits, retryAfter } = await throttleHit(pair, LOGIN_WINDOW_S)
    if (hits > LOGIN_FAILURES) return { blocked: tooManyRequests(retryAfter), forget: async () => {} }
    keys.push(pair)
    if (ipKey) {
      const ipHit = await throttleHit(ipKey, LOGIN_WINDOW_S)
      if (ipHit.hits > LOGIN_IP_FAILURES) return { blocked: tooManyRequests(ipHit.retryAfter), forget: async () => {} }
    }
  }
  if ((await throttleHit(perEmail, LOGIN_WINDOW_S)).hits > SLOW_AFTER_FAILURES) {
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  return {
    forget: async () => {
      await throttleClear(...keys)
      if (ipKey) await throttleUndo(ipKey)
    }
  }
}

export async function handleResend(req: Request) {
  const { email, password } = await readBody(req)
  if (!isEmail(email) || typeof password !== 'string') return errorResponse(422, 'Enter email and password.')
  const guard = await guardPassword(req, email)
  if (guard.blocked) return guard.blocked
  const profile = await findProfileByEmail(email)
  if (!profile) {
    await burnPasswordCheck(password)
    return errorResponse(400, 'Check your credentials or sign in if already verified.')
  }
  const passwordOk = await verifyPassword(password, profile.password_hash ?? '')
  if (!profile.is_active || profile.email_confirmed || !passwordOk) {
    return errorResponse(400, 'Check your credentials or sign in if already verified.')
  }
  await guard.forget()
  try {
    // During the cooldown the answer is the same; the link already sent still works.
    await emailLinkWithCooldown('signup', profile.email)
    return json({ message: 'Confirmation email sent.' })
  } catch (e) {
    return failure(503, 'EMAIL_FAILED', 'Could not send email. Please retry in a minute.', e)
  }
}

export async function handleRegister(req: Request): Promise<Response> {
  // Any role in the body is ignored: only an admin can make someone an instructor.
  const { name, email, password, ageGroup, guardianCode } = await readBody(req)
  if (ageGroup !== 'adult' && ageGroup !== 'child') return errorResponse(422, 'Update the app and select an age group.')
  if (ageGroup === 'child' && (typeof guardianCode !== 'string' || !/^[a-f0-9]{32}$/.test(guardianCode))) {
    return errorResponse(403, 'A parent or guardian must complete verification first.')
  }
  if (ageGroup === 'adult' && guardianCode) return errorResponse(422, 'Select the parent-assisted route.')

  if (typeof name !== 'string' || !name.trim()) return errorResponse(422, 'Name is required.')
  if (!isEmail(email)) return errorResponse(422, 'A valid email is required.')
  if (typeof password !== 'string' || password.length < 8) return errorResponse(422, 'Password must be at least 8 characters.')

  const ip = clientIp(req)
  if (ip) {
    const { hits, retryAfter } = await throttleHit(await throttleKey('register', ip), 3600)
    if (hits > REGISTRATIONS_PER_HOUR) return tooManyRequests(retryAfter)
  }

  const normalizedEmail = email.toLowerCase()

  const existing = await findProfileByEmail(normalizedEmail)
  if (existing) return errorResponse(409, 'An account with this email already exists.')

  const id = crypto.randomUUID()
  const passwordHash = await hashPassword(password)

  const { error: profileError } = await supabase.from('profiles').insert({
    id,
    name: name.trim(),
    email: normalizedEmail,
    role: 'student',
    age_group: ageGroup,
    guardian_proof: ageGroup === 'child' ? await sha256Hex(String(guardianCode)) : null,
    password_hash: passwordHash
  })
  if (profileError?.code === 'P7010') return errorResponse(403, 'Guardian approval is invalid, expired or already used.')
  if (profileError?.code === '23505') return errorResponse(409, 'An account with this email already exists.')
  if (profileError) return failure(500, 'REGISTER_FAILED', 'Failed to create account.', profileError)

  // Store a confirmation token and deliver the confirmation email via Zoho SMTP.
  try {
    await emailLinkWithCooldown('signup', normalizedEmail)
  } catch (e) {
    return failure(503, 'EMAIL_FAILED', 'Account created. Use Resend confirmation on the login page to retry email delivery.', e)
  }

  const profile = await getProfile(id)
  if (!profile) return errorResponse(500, 'Account created but profile could not be loaded.')

  return json({ user: mapProfile(profile), pendingConfirmation: true }, 201)
}

export async function handleLogin(req: Request): Promise<Response> {
  const { email, password } = await readBody(req)
  if (!isEmail(email) || typeof password !== 'string' || !password) return errorResponse(422, 'Email and password are required.')

  const guard = await guardPassword(req, email)
  if (guard.blocked) return guard.blocked

  const profile = await findProfileByEmail(email)
  if (!profile) {
    await burnPasswordCheck(password)
    return errorResponse(401, 'Invalid email or password.')
  }

  const ok = await verifyPassword(password, profile.password_hash ?? '')
  if (!ok) return errorResponse(401, 'Invalid email or password.')
  await guard.forget()

  // Only someone who knows the password learns the state of the account.
  if (profile.email_confirmed === false) return errorResponse(403, 'Please confirm your email address before signing in.')
  if (!profile.is_active) return errorResponse(403, 'This account has been disabled.')

  if (passwordNeedsRehash(profile.password_hash ?? '')) {
    const passwordHash = await hashPassword(password)
    const { error: rehashError } = await supabase.from('profiles').update({ password_hash: passwordHash }).eq('id', profile.id)
    if (rehashError) console.error('[PASSWORD_REHASH_FAILED]', rehashError.code ?? '', rehashError.message)
  }

  const token = await createSession(req, profile.id)
  await supabase.from('profiles').update({ last_sign_in_at: new Date().toISOString() }).eq('id', profile.id)

  return json({ user: mapProfile(profile), token })
}

export async function handleMe(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(401, 'No profile found for this account.')

  return json({ user: mapProfile(profile) })
}

export async function handleLogout(req: Request): Promise<Response> {
  const token = bearerToken(req)
  if (token) {
    const tokenHash = await sha256Hex(token)
    await supabase.from('user_sessions').update({ is_revoked: true }).eq('token_hash', tokenHash)
  }
  return new Response(null, { status: 204, headers: corsHeaders })
}

const PROFILE_FIELDS = ['name', 'avatar', 'title', 'bio', 'skills', 'headline', 'website'] as const

export async function handleProfile(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}
  for (const field of PROFILE_FIELDS) {
    if (body[field] !== undefined) patch[field] = body[field]
  }
  if (patch.name !== undefined && (typeof patch.name !== 'string' || !patch.name.trim())) {
    return errorResponse(422, 'Name must be a non-empty string.')
  }

  if (Object.keys(patch).length > 0) {
    const { error } = await supabase.from('profiles').update(patch).eq('id', user.id)
    if (error) return failure(400, 'PROFILE_UPDATE_FAILED', 'Could not update your profile.', error)
  }

  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(500, 'Profile could not be loaded.')

  return json({ user: mapProfile(profile) })
}

export async function handleChangePassword(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const { currentPassword, newPassword } = await readBody(req)
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return errorResponse(422, 'Current and new passwords are required.')
  }
  if (newPassword.length < 8) return errorResponse(422, 'New password must be at least 8 characters.')

  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(401, 'No profile found for this account.')

  const guard = await guardPassword(req, profile.email)
  if (guard.blocked) return guard.blocked
  const ok = await verifyPassword(currentPassword, profile.password_hash ?? '')
  if (!ok) return errorResponse(400, 'Current password is incorrect.')
  await guard.forget()

  const passwordHash = await hashPassword(newPassword)
  const { error } = await supabase.from('profiles').update({ password_hash: passwordHash }).eq('id', user.id)
  if (error) return failure(400, 'PASSWORD_UPDATE_FAILED', 'Could not update your password.', error)

  return json({ message: 'Password updated.' })
}

export async function handleDeleteAccount(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const { password } = await readBody(req)
  if (typeof password !== 'string') return errorResponse(422, 'Current password is required.')

  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(401, 'No profile found for this account.')

  const guard = await guardPassword(req, profile.email)
  if (guard.blocked) return guard.blocked
  const ok = await verifyPassword(password, profile.password_hash ?? '')
  if (!ok) return errorResponse(400, 'Current password is incorrect.')
  await guard.forget()

  const { error } = await supabase.rpc('close_account', { p_user: profile.id })
  // keep_an_active_admin trigger
  if (error?.code === 'PT409') return errorResponse(409, 'You are the last active admin. Make someone else an admin first.')
  if (ownsCourses(error)) {
    return json({
      error: 'You still own courses. Contact an admin to reassign them, then delete your account.', code: 'USER_OWNS_COURSES'
    }, 409)
  }
  if (error) return failure(400, 'ACCOUNT_DELETE_FAILED', 'Could not delete your account. Contact support if this continues.', error)

  await removeAvatarObject(profile.avatar)
  return new Response(null, { status: 204, headers: corsHeaders })
}

// ---------------------------------------------------------------------------
// Account management (self-service)
// ---------------------------------------------------------------------------

const PREFERENCE_BOOLS = [
  'email_notifications',
  'course_notifications',
  'assignment_notifications',
  'marketing_notifications',
  'public_profile',
  'show_learning',
  'show_skills'
] as const

export async function handleMyPreferences(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const { data, error } = await supabase
    .from('user_preferences')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle()
  if (error) return failure(500, 'PREFERENCES_LOAD_FAILED', 'Failed to load preferences.', error)

  return json({
    preferences: {
      emailNotifications: data?.email_notifications ?? true,
      courseNotifications: data?.course_notifications ?? true,
      assignmentNotifications: data?.assignment_notifications ?? true,
      marketingNotifications: data?.marketing_notifications ?? false,
      publicProfile: data?.public_profile ?? true,
      showLearning: data?.show_learning ?? true,
      showSkills: data?.show_skills ?? true,
      language: data?.language ?? 'en',
      updatedAt: data?.updated_at ?? null
    }
  })
}

export async function handleUpdateMyPreferences(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}
  for (const key of PREFERENCE_BOOLS) {
    const camel = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
    if (typeof body[camel] === 'boolean') patch[key] = body[camel]
  }
  if (typeof body.language === 'string' && /^[a-z]{2}(-[A-Za-z]+)?$/.test(body.language)) patch.language = body.language
  patch.updated_at = new Date().toISOString()

  const { data, error } = await supabase
    .from('user_preferences')
    .upsert({ user_id: user.id, ...patch }, { onConflict: 'user_id' })
    .select('*')
    .single()
  if (error) return failure(500, 'PREFERENCES_SAVE_FAILED', 'Failed to save preferences.', error)

  return json({
    preferences: {
      emailNotifications: data.email_notifications,
      courseNotifications: data.course_notifications,
      assignmentNotifications: data.assignment_notifications,
      marketingNotifications: data.marketing_notifications,
      publicProfile: data.public_profile,
      showLearning: data.show_learning,
      showSkills: data.show_skills,
      language: data.language,
      updatedAt: data.updated_at
    }
  })
}

const EMAIL_CHANGES_PER_HOUR = 5

/**
 * Seconds until an email change would be accepted: when the last limit that
 * would refuse the next attempt runs out. The mail limits and their keys are
 * those of emailLinkWithCooldown in email.ts.
 */
async function emailChangeWait(accountKey: string, newEmail: string): Promise<number> {
  const allowed = new Map([
    [await throttleKey('mail-recent:change', newEmail), 1],
    [await throttleKey('mail-hour:change', newEmail), 5],
    [accountKey, EMAIL_CHANGES_PER_HOUR]
  ])
  const { data, error } = await supabase.from('auth_throttle').select('key, hits, expires_at').in('key', [...allowed.keys()])
  if (error) {
    console.error('[THROTTLE_UNAVAILABLE]', error.message)
    return 120
  }
  const waits = data.filter((t) => t.hits >= allowed.get(t.key)!)
    .map((t) => Math.ceil((new Date(t.expires_at).getTime() - Date.now()) / 1000))
  return Math.max(1, ...waits)
}

export async function handleChangeEmail(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')
  if (!user.email) return errorResponse(400, 'Your account has no email address.')

  const { newEmail, password } = await readBody(req)
  if (typeof newEmail !== 'string' || !isEmail(newEmail)) return errorResponse(422, 'A valid new email is required.')
  if (typeof password !== 'string' || !password) return errorResponse(422, 'Your current password is required.')
  if (newEmail.toLowerCase() === user.email.toLowerCase()) return errorResponse(422, 'New email is the same as your current email.')

  const profile = await getProfile(user.id)
  if (!profile) return errorResponse(401, 'No profile found for this account.')

  const guard = await guardPassword(req, profile.email)
  if (guard.blocked) return guard.blocked
  const ok = await verifyPassword(password, profile.password_hash ?? '')
  if (!ok) return errorResponse(400, 'Current password is incorrect.')
  await guard.forget()

  const dup = await findProfileByEmail(newEmail)
  if (dup && dup.id !== user.id) return errorResponse(409, 'An account with this email already exists.')

  // The current address stays in force until the new one is verified by link.
  const pendingEmail = newEmail.toLowerCase()
  // Per account too, or one user could mail any number of strangers.
  const changes = await throttleKey('email-change', user.id)
  const { hits, retryAfter } = await throttleHit(changes, 3600)
  if (hits > EMAIL_CHANGES_PER_HOUR) return tooManyRequests(retryAfter)
  let sent: boolean
  try {
    sent = await emailLinkWithCooldown('change', profile.email, pendingEmail)
  } catch (e) {
    await throttleUndo(changes)
    return failure(503, 'EMAIL_FAILED', 'Could not send the confirmation email. Your email has not changed; please try again.', e)
  }
  if (!sent) {
    await throttleUndo(changes) // nothing was mailed
    return tooManyRequests(await emailChangeWait(changes, pendingEmail))
  }

  return json({
    message: 'Check your new inbox for a link to finish changing your email.', email: profile.email, pendingEmail
  })
}

export async function handleUploadAvatar(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const body = await readBody(req)
  const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : ''
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i.exec(dataUrl)
  if (!match) return errorResponse(422, 'Provide a valid base64 image data URL.')

  const declared = match[1].toLowerCase()
  if (match[2].length > MAX_AVATAR_BASE64) return errorResponse(413, 'Image must be 2 MB or smaller.')
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0))
  } catch {
    return errorResponse(422, 'Provide a valid base64 image data URL.')
  }
  if (bytes.byteLength > MAX_AVATAR_BYTES) return errorResponse(413, 'Image must be 2 MB or smaller.')
  if (!avatarFormatMatches(declared, bytes)) {
    return errorResponse(422, 'Provide a valid PNG, JPEG, WebP or GIF image.')
  }

  const ext = declared === 'jpg' || declared === 'jpeg' ? 'jpg' : declared
  const current = await getProfile(user.id)
  const path = `${user.id}/${Date.now()}.${ext}`
  const { error: uploadError } = await supabase.storage.from('avatars').upload(path, bytes, {
    contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}`,
    upsert: true
  })
  if (uploadError) return failure(500, 'AVATAR_UPLOAD_FAILED', 'Failed to upload avatar.', uploadError)

  const avatar = `${SUPABASE_URL}/storage/v1/object/public/avatars/${path}`
  const { error: profileError } = await supabase.from('profiles').update({ avatar }).eq('id', user.id)
  if (profileError) {
    await removeAvatarObject(avatar)
    return failure(500, 'AVATAR_UPDATE_FAILED', 'Failed to update avatar.', profileError)
  }

  await removeAvatarObject(current?.avatar)
  return json({ avatar })
}

export async function handleMySessions(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const currentHash = await currentSessionHash(req)
  const { data, error } = await supabase
    .from('user_sessions')
    .select('id, token_hash, user_agent, ip, is_revoked, created_at, last_seen_at, expires_at')
    .eq('user_id', user.id)
    .order('last_seen_at', { ascending: false })
    .limit(50)
  if (error) return failure(500, 'SESSIONS_LOAD_FAILED', 'Failed to load sessions.', error)

  const sessions = (data ?? []).map((s) => ({
    id: s.id,
    userAgent: s.user_agent,
    ip: s.ip,
    createdAt: s.created_at,
    lastSeenAt: s.last_seen_at,
    expiresAt: s.expires_at,
    current: currentHash ? s.token_hash === currentHash : false,
    revoked: s.is_revoked
  }))
  return json({ sessions })
}

export async function handleRevokeSessions(req: Request): Promise<Response> {
  const user = await authUser(req)
  if (!user) return errorResponse(401, 'Not authenticated.')

  const currentHash = await currentSessionHash(req)
  if (currentHash) {
    const { error } = await supabase
      .from('user_sessions')
      .update({ is_revoked: true })
      .eq('user_id', user.id)
      .neq('token_hash', currentHash)
    if (error) return failure(500, 'SESSIONS_REVOKE_FAILED', 'Failed to revoke sessions.', error)
  }

  return json({ message: 'Other sessions signed out.' })
}

export async function handleForgotPassword(req: Request): Promise<Response> {
  const { email } = await readBody(req)
  if (!isEmail(email)) return errorResponse(422, 'A valid email is required.')

  const ip = clientIp(req)
  if (ip) {
    const { hits, retryAfter } = await throttleHit(await throttleKey('forgot-ip', ip), 3600)
    if (hits > FORGOT_PER_IP) return tooManyRequests(retryAfter)
  }

  // Do not leak whether the account exists — same response either way.
  try {
    // Limited per address whether or not it has an account.
    await emailLinkWithCooldown('recovery', email)
  } catch (e) {
    // Respond identically, but leave a trace for operators.
    console.error('[EMAIL_FAILED]', (e as Error).message)
  }

  return json({ message: 'If that email exists, a reset link has been sent.' })
}

export async function handleResetPassword(req: Request): Promise<Response> {
  const { token, password } = await readBody(req)
  if (typeof token !== 'string' || !token) return errorResponse(400, 'Invalid or expired reset token.')
  if (typeof password !== 'string' || password.length < 8) return errorResponse(422, 'Password must be at least 8 characters.')

  const tokenHash = await sha256Hex(token)
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, reset_token_hash, reset_token_expires_at')
    .eq('reset_token_hash', tokenHash)
    .maybeSingle()
  if (error || !data) return errorResponse(400, 'Invalid or expired reset token.')
  if (!data.reset_token_expires_at || new Date(data.reset_token_expires_at).getTime() < Date.now()) {
    return errorResponse(400, 'Invalid or expired reset token.')
  }

  const passwordHash = await hashPassword(password)
  const { error: pwError } = await supabase
    .from('profiles')
    .update({ password_hash: passwordHash, reset_token_hash: null, reset_token_expires_at: null })
    .eq('id', data.id).eq('reset_token_hash', tokenHash)
    .gt('reset_token_expires_at', new Date().toISOString()).select('id').single()
  if (pwError) return errorResponse(400, 'This link is no longer valid.')
  await clearMailCooldown('recovery', data.email)

  return json({ message: 'Password updated.' })
}

export async function handleVerifyEmail(req: Request): Promise<Response> {
  const { token } = await readBody(req)
  if (typeof token !== 'string' || !token) return errorResponse(400, 'Invalid or expired verification token.')

  const tokenHash = await sha256Hex(token)
  const { data, error } = await supabase
    .from('profiles')
    .select('id, pending_email, confirmation_token_hash, confirmation_token_expires_at')
    .eq('confirmation_token_hash', tokenHash)
    .maybeSingle()
  if (error || !data) return errorResponse(400, 'Invalid or expired verification token.')
  if (!data.confirmation_token_expires_at || new Date(data.confirmation_token_expires_at).getTime() < Date.now()) {
    return errorResponse(400, 'Invalid or expired verification token.')
  }

  const { error: updError } = await supabase
    .from('profiles')
    .update({
      email_confirmed: true, confirmation_token_hash: null, confirmation_token_expires_at: null,
      // Finishing an email change also voids reset links sent to the old address.
      ...(data.pending_email && {
        email: data.pending_email, pending_email: null, reset_token_hash: null, reset_token_expires_at: null
      })
    })
    .eq('id', data.id).eq('confirmation_token_hash', tokenHash)
    .gt('confirmation_token_expires_at', new Date().toISOString()).select('id').single()
  if (updError?.code === '23505') return errorResponse(409, 'An account with this email already exists.')
  if (updError) return errorResponse(400, 'This link is no longer valid.')

  return json({ message: 'Email verified.' })
}
