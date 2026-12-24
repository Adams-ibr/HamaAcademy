import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'

const routes = new Map([
  ['/me/lists', 'learning_lists'],
  ['/me/messages', 'course_mail'],
  ['/me/forum', 'course_forum'],
  ['/me/assignments', 'course_work'],
  ['/me/teaching/assignments', 'course_work'],
  ['/me/teaching/report', 'teaching_report']
])

export function learningRoute(path: string) {
  return routes.has(path)
}

export async function learningRequest(db: SupabaseClient, path: string, req: Request,
  profile: { id: string; role: string }) {
  const rpc = routes.get(path)
  const teaching = path.startsWith('/me/teaching/')
  const write = req.method === 'POST'
  if (!rpc || (write ? rpc === 'teaching_report' : req.method !== 'GET')) {
    return Response.json({ error: 'Unsupported request.' }, { status: 405 })
  }
  if (teaching && !['admin', 'instructor'].includes(profile.role)) {
    return Response.json({ error: 'Instructor access required.' }, { status: 403 })
  }
  const body = write ? await req.json() : {}
  const args: Record<string, unknown> = { p_user: profile.id }
  if (rpc === 'course_mail') {
    args.p_peer = write ? body.peer : new URL(req.url).searchParams.get('peer') || null
    if (write) {
      if (!body.peer || typeof body.text !== 'string') return Response.json({ error: 'Choose a recipient and message.' }, { status: 422 })
      args.p_text = body.text
    }
  } else if (rpc === 'learning_lists') {
    if (write) Object.assign(args, { p_list: body.list, p_course: body.courseId, p_add: body.add })
  } else {
    if (rpc === 'course_work') args.p_teaching = teaching
    if (write) Object.assign(args, { p_action: body.action, p_data: body })
  }
  const { data, error } = await db.rpc(rpc, args)
  if (!error) return Response.json(data)
  if (error.code === 'P0001') return Response.json({ error: error.message }, { status: 422 })
  if (error.code?.startsWith('22')) return Response.json({ error: 'Invalid request data.' }, { status: 422 })
  return Response.json({ error: 'Could not load or save this information.' }, { status: 500 })
}
