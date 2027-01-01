import { requireAdmin, requireUser } from './identity.ts'
import { selectAll } from './paging.ts'
import { errorResponse, failure, json, supabase } from './runtime.ts'
import { pathId, uuid } from './users.ts'

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export async function handleAdminListAnnouncements(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('announcements')
    .select('*, profiles!announcements_author_id_fkey(id, name), courses(id, title)')
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return failure(500, 'ANNOUNCEMENTS_LOAD_FAILED', 'Failed to load announcements.', error)

  const announcements = (data ?? []).map((a) => ({
    id: a.id,
    authorId: a.author_id,
    authorName: a.profiles?.name ?? 'Admin',
    courseId: a.course_id ?? undefined,
    courseTitle: a.courses?.title ?? undefined,
    title: a.title,
    body: a.body,
    createdAt: a.created_at
  }))
  return json({ announcements })
}

export async function handleAdminCreateAnnouncement(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  let body: { title?: string; message?: string; courseId?: string | null }
  try {
    body = await req.json()
  } catch {
    return errorResponse(400, 'Invalid JSON body.')
  }
  const title = (body.title ?? '').trim()
  const message = (body.message ?? '').trim()
  if (!title) return errorResponse(422, 'Announcement title is required.')
  if (body.courseId && !uuid(body.courseId)) return errorResponse(422, 'Course does not exist.')

  const { data: announcement, error: insertError } = await supabase
    .from('announcements')
    .insert({
      author_id: guard.profile.id,
      course_id: body.courseId || null,
      title,
      body: message
    })
    .select('*')
    .single()
  if (insertError?.code === '23503' && body.courseId) return errorResponse(422, 'Course does not exist.')
  if (insertError || !announcement) {
    return failure(500, 'ANNOUNCEMENT_CREATE_FAILED', 'Failed to create announcement.', insertError)
  }

  const { data: users, error: usersError } = await selectAll<{ id: string }>('profiles', 'id')
  if (usersError) return failure(500, 'ANNOUNCEMENT_NOTIFY_FAILED', 'The announcement was saved, but notifications could not be sent.', usersError)
  const userIds = users.map((u) => u.id)
  if (userIds.length > 0) {
    const rows = userIds.map((uid: string) => ({
      user_id: uid,
      type: 'announcement',
      title,
      message,
      link: '/notifications'
    }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from('notifications').insert(rows.slice(i, i + 500))
      if (error) return failure(500, 'ANNOUNCEMENT_NOTIFY_FAILED', `The announcement was saved, but only ${i} of ${rows.length} people were notified.`, error)
    }
  }

  return json({ announcement: { id: announcement.id, title, body: message, createdAt: announcement.created_at } })
}

export async function handleAdminDeleteAnnouncement(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'Announcement not found.')

  const { data, error } = await supabase.from('announcements').delete().eq('id', id).select('id')
  if (error) return failure(500, 'ANNOUNCEMENT_DELETE_FAILED', 'Failed to delete announcement.', error)
  if (!data.length) return errorResponse(404, 'Announcement not found.')
  return json({ ok: true })
}

export async function handleMyAnnouncements(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('announcements')
    .select('*, profiles!announcements_author_id_fkey(id, name), courses(id, title)')
    .is('course_id', null)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) return failure(500, 'ANNOUNCEMENTS_LOAD_FAILED', 'Failed to load announcements.', error)

  const announcements = (data ?? []).map((a) => ({
    id: a.id,
    authorName: a.profiles?.name ?? 'HamaAcademy',
    title: a.title,
    body: a.body,
    createdAt: a.created_at
  }))
  return json({ announcements })
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export async function handleMyNotifications(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', guard.profile.id)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return failure(500, 'NOTIFICATIONS_LOAD_FAILED', 'Failed to load notifications.', error)

  const notifications = (data ?? []).map((n) => ({
    id: n.id,
    userId: n.user_id,
    type: n.type,
    title: n.title,
    message: n.message,
    read: n.is_read,
    link: n.link ?? undefined,
    createdAt: n.created_at
  }))
  return json({ notifications })
}

export async function handleMarkNotificationsRead(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', guard.profile.id)
    .eq('is_read', false)
  if (error) return failure(500, 'NOTIFICATIONS_UPDATE_FAILED', 'Failed to update notifications.', error)
  return json({ ok: true })
}
