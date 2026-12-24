import {
  findProfileByEmail,
  getProfile,
  hashPassword,
  isEmail,
  mapProfile,
  requireAdmin,
  type ProfileRow
} from './identity.ts'
import { corsHeaders, errorResponse, json, readBody, supabase } from './runtime.ts'

interface AdminUserRow extends ProfileRow {
  lastSignInAt?: string
}

function mapAdminUser(p: AdminUserRow) {
  return { ...mapProfile(p), lastSignInAt: p.lastSignInAt }
}

export async function handleAdminListUsers(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const search = (url.searchParams.get('search') ?? '').trim().toLowerCase()
  const role = url.searchParams.get('role') ?? 'all'
  const status = url.searchParams.get('status') ?? 'all'
  const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1)
  const perPage = Math.min(100, Math.max(1, parseInt(url.searchParams.get('perPage') ?? '25', 10) || 25))
  const offset = (page - 1) * perPage

  let query = supabase.from('profiles').select('*', { count: 'exact' })
  if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`)
  if (role !== 'all') query = query.eq('role', role)
  if (status === 'active') query = query.eq('is_active', true)
  if (status === 'suspended') query = query.eq('is_active', false)

  const { data, count, error } = await query
    .order('joined_at', { ascending: false })
    .range(offset, offset + perPage - 1)

  if (error) return errorResponse(500, 'Failed to load users: ' + error.message)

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
  if (profileError) return errorResponse(500, 'Failed to create profile: ' + profileError.message)

  const profile = await getProfile(id)
  if (!profile) return errorResponse(500, 'Account created but profile could not be loaded.')

  return json({ user: mapProfile(profile) }, 201)
}

export async function handleAdminUpdateUser(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').pop() ?? ''
  if (!id) return errorResponse(422, 'User id is required.')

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

  const { error } = await supabase.from('profiles').update(patch).eq('id', id)
  if (error) return errorResponse(500, 'Failed to update user: ' + error.message)

  const profile = await getProfile(id)
  return json({ user: profile ? mapProfile(profile) : null })
}

export async function handleAdminDeleteUser(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').pop() ?? ''
  if (!id) return errorResponse(422, 'User id is required.')

  const target = await getProfile(id)
  if (!target) return errorResponse(404, 'User not found.')

  if (id === guard.profile.id) return errorResponse(400, 'You cannot delete your own account.')

  const { error } = await supabase.from('profiles').delete().eq('id', id)
  if (error) return errorResponse(500, 'Failed to delete user: ' + error.message)

  return new Response(null, { status: 204, headers: corsHeaders })
}

export async function handleAdminListInstructors(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('profiles')
    .select('id, name')
    .in('role', ['instructor', 'admin', 'support'])
    .order('name')
  if (error) return errorResponse(500, 'Failed to load instructors: ' + error.message)

  return json({ instructors: (data ?? []).map((p) => ({ id: p.id, name: p.name })) })
}

export async function handleAdminListInstructorsDetailed(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const search = (url.searchParams.get('search') ?? '').trim().toLowerCase()
  const status = url.searchParams.get('status') ?? 'all'

  let query = supabase
    .from('profiles')
    .select('*, courses:courses!courses_instructor_id_fkey(id, title, student_count, rating, price, status)', { count: 'exact' })
    .in('role', ['instructor', 'admin'])

  if (status === 'active') query = query.eq('is_active', true)
  if (status === 'suspended') query = query.eq('is_active', false)
  if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,title.ilike.%${search}%`)

  query = query.order('joined_at', { ascending: false })

  const { data, count, error } = await query
  if (error) return errorResponse(500, 'Failed to load instructors: ' + error.message)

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
  const password = typeof body.password === 'string' ? body.password : 'Password123!'
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const headline = typeof body.headline === 'string' ? body.headline.trim() : ''
  const bio = typeof body.bio === 'string' ? body.bio.trim() : ''
  const skills = Array.isArray(body.skills) ? body.skills : typeof body.skills === 'string' ? body.skills.split(',').map((s) => s.trim()).filter(Boolean) : []

  if (!name || !email) return errorResponse(422, 'Name and email are required.')

  const { data: existing } = await supabase.from('profiles').select('id, role').eq('email', email).maybeSingle()
  if (existing) {
    const { data: updated, error: updateErr } = await supabase
      .from('profiles')
      .update({
        role: 'instructor',
        title: title || undefined,
        headline: headline || undefined,
        bio: bio || undefined,
        skills: skills.length > 0 ? skills : undefined,
        is_active: true
      })
      .eq('id', existing.id)
      .select('*')
      .single()
    if (updateErr) return errorResponse(500, 'Failed to promote user: ' + updateErr.message)
    return json({ instructor: mapProfile(updated) })
  }

  const passwordHash = await hashPassword(password)
  const { data: created, error: createErr } = await supabase
    .from('profiles')
    .insert({
      name,
      email,
      role: 'instructor',
      password_hash: passwordHash,
      title,
      headline,
      bio,
      skills,
      email_confirmed: true,
      is_active: true
    })
    .select('*')
    .single()
  if (createErr) return errorResponse(500, 'Failed to create instructor: ' + createErr.message)

  return json({ instructor: mapProfile(created) })
}

export async function handleAdminUpdateInstructor(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
  if (!id) return errorResponse(422, 'Instructor id is required.')

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}
  if (typeof body.name === 'string') patch.name = body.name.trim()
  if (typeof body.title === 'string') patch.title = body.title.trim()
  if (typeof body.headline === 'string') patch.headline = body.headline.trim()
  if (typeof body.bio === 'string') patch.bio = body.bio.trim()
  if (typeof body.is_active === 'boolean') patch.is_active = body.is_active
  if (typeof body.isActive === 'boolean') patch.is_active = body.isActive
  if (Array.isArray(body.skills)) patch.skills = body.skills

  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single()

  if (error) return errorResponse(500, 'Failed to update instructor: ' + error.message)
  return json({ instructor: mapProfile(data) })
}

export async function handleAdminDeleteInstructor(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
  if (!id) return errorResponse(422, 'Instructor id is required.')

  // Demote to student rather than deleting to preserve course history
  const { data, error } = await supabase
    .from('profiles')
    .update({ role: 'student', is_active: false })
    .eq('id', id)
    .select('*')
    .single()

  if (error) return errorResponse(500, 'Failed to remove instructor: ' + error.message)
  return json({ ok: true, profile: mapProfile(data) })
}

export async function handlePublicListInstructors(req: Request): Promise<Response> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, title, bio, headline, skills, student_count, course_count, rating, avatar')
    .in('role', ['instructor'])
    .eq('is_active', true)
    .order('student_count', { ascending: false })
  if (error) return errorResponse(500, 'Failed to load instructors: ' + error.message)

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
