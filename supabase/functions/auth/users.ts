import {
  findProfileByEmail,
  getProfile,
  hashPassword,
  isEmail,
  mapProfile,
  requireAdmin,
  unusablePassword,
  type ProfileRow
} from './identity.ts'
import { generateAndEmailLink } from './email.ts'
import { corsHeaders, errorResponse, failure, json, readBody, supabase } from './runtime.ts'

const LAST_ADMIN = 'This is the last active admin. Make someone else an admin first.'
const COURSE_AUTHORS = ['instructor', 'admin']

const userOwnsCourses = () => json({ error: 'This user owns courses. Reassign their courses first.', code: 'USER_OWNS_COURSES' }, 409)

/** An instructor-only write matched no row: say whether the account is missing or is not an instructor. */
async function notAnInstructor(id: string): Promise<Response> {
  if (!await getProfile(id)) return errorResponse(404, 'Instructor not found.')
  return errorResponse(409, 'This account is not an instructor. Manage it under Users.')
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The id in the form the database returns it, or null if it is not a UUID (which the database would refuse). */
export function uuid(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null
}

/** The id at this position of the request path, counted from the end. */
export function pathId(req: Request, position = -1): string | null {
  return uuid(new URL(req.url).pathname.split('/').filter(Boolean).at(position))
}

/** Whether deleting an account failed because it owns courses. */
export function ownsCourses(error: { code?: string; message: string } | null): boolean {
  return error?.code === '23503' && error.message.includes('courses_instructor_id_fkey')
}

/** The search text without control characters; empty means no search. */
export function searchText(url: URL): string {
  return (url.searchParams.get('search') ?? '').replace(/\p{Cc}/gu, '').trim().toLowerCase()
}

/**
 * An ilike pattern matching the text literally. PostgREST turns every * into %,
 * even when escaped, so * matches any one character.
 */
export function likePattern(raw: string): string {
  return raw.toWellFormed().replace(/\p{Cc}/gu, '').replace(/[\\%_]/g, '\\$&').replaceAll('*', '_')
}

/**
 * A PostgREST or() filter: any of the columns contains the text, taken literally.
 * The value is quoted, so commas, dots and parentheses cannot add conditions.
 */
export function searchFilter(columns: string[], raw: string): string {
  const quoted = `"%${likePattern(raw.slice(0, 100)).replace(/[\\"]/g, '\\$&')}%"`
  return columns.map((column) => `${column}.ilike.${quoted}`).join(',')
}

export async function handleAdminListUsers(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const search = searchText(url)
  const role = url.searchParams.get('role') ?? 'all'
  const status = url.searchParams.get('status') ?? 'all'
  const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1)
  const perPage = Math.min(100, Math.max(1, parseInt(url.searchParams.get('perPage') ?? '25', 10) || 25))
  const offset = (page - 1) * perPage

  let query = supabase.from('profiles').select('*', { count: 'exact' })
  if (search) query = query.or(searchFilter(['name', 'email'], search))
  if (role !== 'all') query = query.eq('role', role)
  if (status === 'active') query = query.eq('is_active', true)
  if (status === 'suspended') query = query.eq('is_active', false)

  const { data, count, error } = await query
    .order('joined_at', { ascending: false })
    .range(offset, offset + perPage - 1)

  if (error) return failure(500, 'USERS_LOAD_FAILED', 'Failed to load users.', error)

  const rows = (data ?? []) as ProfileRow[]
  const users = rows.map((r) => ({
    ...mapProfile(r),
    lastSignInAt: r.last_sign_in_at ?? undefined
  }))

  return json({ users, total: count ?? rows.length, page, perPage, hasMore: (count ?? 0) > offset + rows.length })
}

export async function handleAdminCreateUser(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const body = await readBody(req)
  const { name, email, password, role } = body as { name?: string; email?: string; password?: string; role?: string }
  if (typeof name !== 'string' || !name.trim()) return errorResponse(422, 'Name is required.')
  if (!isEmail(email)) return errorResponse(422, 'A valid email is required.')
  if (typeof password !== 'string' || password.length < 8) return errorResponse(422, 'Password must be at least 8 characters.')
  if (role !== 'student' && role !== 'instructor' && role !== 'admin' && role !== 'support') {
    return errorResponse(422, 'Role must be student, instructor, admin or support.')
  }

  const id = crypto.randomUUID()
  const passwordHash = await hashPassword(password)
  const normalizedEmail = email.toLowerCase()

  const existing = await findProfileByEmail(normalizedEmail)
  if (existing) return errorResponse(409, 'An account with this email already exists.')

  const { error: profileError } = await supabase.from('profiles').insert({
    id,
    name: name.trim(),
    email: normalizedEmail,
    role,
    password_hash: passwordHash,
    email_confirmed: true
  })
  if (profileError) return failure(500, 'USER_CREATE_FAILED', 'Failed to create profile.', profileError)

  const profile = await getProfile(id)
  if (!profile) return errorResponse(500, 'Account created but profile could not be loaded.')

  return json({ user: mapProfile(profile) }, 201)
}

export async function handleAdminUpdateUser(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'User not found.')

  const target = await getProfile(id)
  if (!target) return errorResponse(404, 'User not found.')

  const body = await readBody(req)
  const allowedRoles = ['student', 'instructor', 'admin', 'support']
  const patch: Record<string, unknown> = {}
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) return errorResponse(422, 'Name must be a non-empty string.')
    patch.name = body.name.trim()
  }
  if (body.role !== undefined) {
    if (!allowedRoles.includes(body.role as string)) return errorResponse(422, 'Invalid role.')
    patch.role = body.role
  }
  if (body.is_active !== undefined && typeof body.is_active === 'boolean') patch.is_active = body.is_active
  if (body.title !== undefined && typeof body.title === 'string') patch.title = body.title || null
  if (body.bio !== undefined && typeof body.bio === 'string') patch.bio = body.bio || null

  if (id === guard.profile.id && patch.is_active === false) {
    return errorResponse(400, 'You cannot suspend your own account.')
  }
  if (id === guard.profile.id && patch.role !== undefined && patch.role !== 'admin') {
    return errorResponse(400, 'You cannot demote your own admin role.')
  }

  if (Object.keys(patch).length === 0) return errorResponse(422, 'No fields to update.')

  // Suspending an owner stays possible, as on the instructor route: an admin must be
  // able to stop an abusive author at once.
  if (patch.role !== undefined && COURSE_AUTHORS.includes(target.role) && !COURSE_AUTHORS.includes(patch.role as string)) {
    const { data: owned } = await supabase.from('courses').select('id').eq('instructor_id', id).limit(1).throwOnError()
    if (owned.length) return userOwnsCourses()
  }

  const { error } = await supabase.from('profiles').update(patch).eq('id', id)
  if (error?.code === 'PT409') return errorResponse(409, LAST_ADMIN) // keep_an_active_admin trigger
  if (error) return failure(500, 'USER_UPDATE_FAILED', 'Failed to update user.', error)

  const profile = await getProfile(id)
  return json({ user: profile ? mapProfile(profile) : null })
}

export async function handleAdminDeleteUser(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'User not found.')

  const target = await getProfile(id)
  if (!target) return errorResponse(404, 'User not found.')

  if (id === guard.profile.id) return errorResponse(400, 'You cannot delete your own account.')

  const { error } = await supabase.from('profiles').delete().eq('id', id)
  if (error?.code === 'PT409') return errorResponse(409, LAST_ADMIN)
  if (ownsCourses(error)) {
    return userOwnsCourses()
  }
  if (error) return failure(500, 'USER_DELETE_FAILED', 'Failed to delete user.', error)

  return new Response(null, { status: 204, headers: corsHeaders })
}

export async function handleAdminListInstructors(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('profiles')
    .select('id, name')
    // Same rule as validOwner in courses.ts: accounts that can sign in and edit courses.
    .in('role', ['instructor', 'admin'])
    .eq('is_active', true)
    .eq('email_confirmed', true)
    .order('name')
  if (error) return failure(500, 'INSTRUCTORS_LOAD_FAILED', 'Failed to load instructors.', error)

  return json({ instructors: (data ?? []).map((p) => ({ id: p.id, name: p.name })) })
}

export async function handleAdminListInstructorsDetailed(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const search = searchText(url)
  const status = url.searchParams.get('status') ?? 'all'

  let query = supabase
    .from('profiles')
    .select('*, courses:courses!courses_instructor_id_fkey(id, title, student_count, rating, price, status)', { count: 'exact' })
    .eq('role', 'instructor')

  if (status === 'active') query = query.eq('is_active', true)
  if (status === 'suspended') query = query.eq('is_active', false)
  if (search) query = query.or(searchFilter(['name', 'email', 'title'], search))

  query = query.order('joined_at', { ascending: false })

  const { data, count, error } = await query
  if (error) return failure(500, 'INSTRUCTORS_LOAD_FAILED', 'Failed to load instructors.', error)

  const rows = (data ?? []) as (ProfileRow & { courses?: { id: string; title: string; student_count: number; rating: number; price: number; status: string }[] })[]
  const instructors = rows.map((p) => {
    const courseList = p.courses ?? []
    const publishedCourses = courseList.filter((c) => c.status === 'published')
    const totalStudents = courseList.reduce((acc, c) => acc + (c.student_count ?? 0), 0)
    const avgRating = courseList.length > 0
      ? Number((courseList.reduce((acc, c) => acc + Number(c.rating ?? 0), 0) / courseList.length).toFixed(1))
      : Number(p.rating ?? 0)

    return {
      id: p.id,
      name: p.name,
      email: p.email,
      role: p.role,
      title: p.title ?? '',
      headline: p.headline ?? '',
      bio: p.bio ?? '',
      avatar: p.avatar ?? '',
      skills: p.skills ?? [],
      website: p.website ?? '',
      isActive: p.is_active,
      joinedAt: p.joined_at,
      courseCount: courseList.length,
      publishedCourseCount: publishedCourses.length,
      studentCount: totalStudents || (p.student_count ?? 0),
      rating: avgRating,
      courses: courseList.map((c) => ({ id: c.id, title: c.title, status: c.status, studentCount: c.student_count, rating: c.rating }))
    }
  })

  return json({ instructors, total: count ?? instructors.length })
}

export async function handleAdminCreateInstructor(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const body = await readBody(req)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const headline = typeof body.headline === 'string' ? body.headline.trim() : ''
  const bio = typeof body.bio === 'string' ? body.bio.trim() : ''
  const skills = Array.isArray(body.skills) ? body.skills : typeof body.skills === 'string' ? body.skills.split(',').map((s) => s.trim()).filter(Boolean) : []

  if (!name || !email) return errorResponse(422, 'Name and email are required.')
  if (!isEmail(email)) return errorResponse(422, 'A valid email is required.')
  if (password && password.length < 8) return errorResponse(422, 'Password must be at least 8 characters.')

  const details = {
    title: title || undefined,
    headline: headline || undefined,
    bio: bio || undefined,
    skills: skills.length > 0 ? skills : undefined
  }

  const { data: existing, error: lookupErr } = await supabase
    .from('profiles').select('id, role, is_active, email_confirmed').eq('email', email).maybeSingle()
  if (lookupErr) return failure(500, 'INSTRUCTOR_CREATE_FAILED', 'Failed to create instructor.', lookupErr)

  if (existing?.role === 'admin' || existing?.role === 'support') {
    return errorResponse(409, 'This email belongs to a staff account. Use another email.')
  }
  if (existing && !existing.is_active) {
    return errorResponse(409, 'This account is suspended. Reactivate it under Users first.')
  }
  if (existing?.role === 'instructor' && existing.email_confirmed) {
    return errorResponse(409, 'This person is already an instructor.')
  }

  let profile: ProfileRow
  if (existing) {
    // The admin vouches for the address, not for whoever set the password: a
    // confirmed account may still be a squatter's whose email the owner clicked.
    // Replacing the hash also revokes sessions and old reset links
    // (invalidate_credentials trigger); only the inbox owner gets back in, through
    // the emailed link. A password sent by the admin is not used.
    // The filters repeat the checks above in case the account changed meanwhile.
    const { data, error } = await supabase.from('profiles').update({
      ...details, name: existing.email_confirmed ? undefined : name, role: 'instructor',
      password_hash: unusablePassword(), email_confirmed: true,
      confirmation_token_hash: null, confirmation_token_expires_at: null, pending_email: null
    }).eq('id', existing.id).eq('email', email).eq('role', existing.role).eq('is_active', true)
      .eq('email_confirmed', existing.email_confirmed).select('*').maybeSingle()
    if (error) return failure(500, 'INSTRUCTOR_CREATE_FAILED', 'Failed to promote user.', error)
    if (!data) return errorResponse(409, 'This account just changed. Reload and try again.')
    profile = data
  } else {
    const { data, error } = await supabase.from('profiles').insert({
      name, email, role: 'instructor', title, headline, bio, skills,
      password_hash: password ? await hashPassword(password) : unusablePassword(),
      email_confirmed: true,
      is_active: true
    }).select('*').single()
    if (error) return failure(500, 'INSTRUCTOR_CREATE_FAILED', 'Failed to create instructor.', error)
    if (password) return json({ instructor: mapProfile(data), setupEmailSent: false })
    profile = data
  }

  // Must follow the hash change, which clears reset tokens.
  let setupEmailSent = true
  try {
    await generateAndEmailLink('setup', email)
  } catch (e) {
    console.error('[EMAIL_FAILED]', (e as Error).message)
    setupEmailSent = false
  }
  return json({ instructor: mapProfile(profile), setupEmailSent, promoted: existing ? true : undefined })
}

export async function handleAdminUpdateInstructor(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'Instructor not found.')

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) return errorResponse(422, 'Name must be a non-empty string.')
    patch.name = body.name.trim()
  }
  if (typeof body.title === 'string') patch.title = body.title.trim()
  if (typeof body.headline === 'string') patch.headline = body.headline.trim()
  if (typeof body.bio === 'string') patch.bio = body.bio.trim()
  if (typeof body.is_active === 'boolean') patch.is_active = body.is_active
  if (typeof body.isActive === 'boolean') patch.is_active = body.isActive
  if (Array.isArray(body.skills)) patch.skills = body.skills
  if (Object.keys(patch).length === 0) return errorResponse(422, 'No fields to update.')

  // The role filter is part of the write, so a role changed meanwhile is respected.
  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', id)
    .eq('role', 'instructor')
    .select('*')
    .maybeSingle()

  if (error) return failure(500, 'INSTRUCTOR_UPDATE_FAILED', 'Failed to update instructor.', error)
  if (!data) return await notAnInstructor(id)
  return json({ instructor: mapProfile(data) })
}

export async function handleAdminDeleteInstructor(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'Instructor not found.')

  const target = await getProfile(id)
  if (target?.role !== 'instructor') return await notAnInstructor(id)
  const { data: owned } = await supabase.from('courses').select('id').eq('instructor_id', id).limit(1).throwOnError()
  if (owned.length) {
    return json({ error: 'This instructor owns courses. Reassign their courses first.', code: 'USER_OWNS_COURSES' }, 409)
  }

  // Demote to student rather than deleting, to keep the account's history.
  // Deactivating revokes every session (invalidate_credentials trigger).
  const { data, error } = await supabase
    .from('profiles')
    .update({ role: 'student', is_active: false })
    .eq('id', id)
    .eq('role', 'instructor')
    .select('*')
    .maybeSingle()

  if (error) return failure(500, 'INSTRUCTOR_REMOVE_FAILED', 'Failed to remove instructor.', error)
  if (!data) return await notAnInstructor(id)
  return json({ ok: true, profile: mapProfile(data) })
}

export async function handlePublicListInstructors(req: Request): Promise<Response> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, title, bio, headline, skills, student_count, course_count, rating, avatar')
    .in('role', ['instructor'])
    .eq('is_active', true)
    .order('student_count', { ascending: false })
  if (error) return failure(500, 'INSTRUCTORS_LOAD_FAILED', 'Failed to load instructors.', error)

  const instructors = (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    title: p.title ?? '',
    bio: p.bio ?? '',
    headline: p.headline ?? '',
    skills: p.skills ?? [],
    studentCount: p.student_count ?? 0,
    courseCount: p.course_count ?? 0,
    rating: Number(p.rating ?? 0),
    avatar: p.avatar ?? ''
  }))
  return json({ instructors })
}
