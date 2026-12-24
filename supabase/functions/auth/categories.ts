import { requireAdmin } from './identity.ts'
import { corsHeaders, errorResponse, json, readBody, supabase } from './runtime.ts'
import { slugify } from './courses.ts'

interface CategoryRow {
  id: string
  name: string
  slug: string
  description: string
  icon: string | null
  color: string | null
  course_count: number
}

export async function handleAdminListCategories(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase.from('categories').select('*').order('name')
  if (error) return errorResponse(500, 'Failed to load categories: ' + error.message)

  const rows = (data ?? []) as CategoryRow[]
  return json({ categories: rows.map(mapCategory) })
}

export async function handleListCategories() {
  const { data, error } = await supabase.from('categories').select('*').order('name')
  if (error) return errorResponse(500, 'Failed to load categories: ' + error.message)
  return json({ categories: (data ?? []).map((c) => mapCategory(c as CategoryRow)) })
}

function mapCategory(c: CategoryRow) {
  return {
    id: c.id, name: c.name, slug: c.slug, description: c.description,
    icon: c.icon ?? undefined, color: c.color ?? undefined, courseCount: c.course_count
  }
}

export async function handleAdminCreateCategory(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const body = await readBody(req)
  const { name, description, icon, color } = body as { name?: string; description?: string; icon?: string; color?: string }

  if (typeof name !== 'string' || !name.trim()) return errorResponse(422, 'Category name is required.')

  const baseSlug = slugify(body.slug as string) || slugify(name)
  if (!baseSlug) return errorResponse(422, 'A valid slug is required.')
  let slug = baseSlug
  const { count } = await supabase.from('categories').select('id', { count: 'exact', head: true }).eq('slug', slug)
  if ((count ?? 0) > 0) slug = `${baseSlug}-${Date.now().toString(36)}`

  const { data, error } = await supabase.from('categories').insert({
    slug,
    name: name.trim(),
    description: typeof description === 'string' ? description : '',
    icon: typeof icon === 'string' && icon.trim() ? icon.trim() : null,
    color: typeof color === 'string' && color.trim() ? color.trim() : null
  }).select('*').single()

  if (error) {
    if (/duplicate key/i.test(error.message)) return errorResponse(409, 'A category with this slug already exists.')
    return errorResponse(500, 'Failed to create category: ' + error.message)
  }

  return json({ category: mapCategory(data as CategoryRow) }, 201)
}

export async function handleAdminUpdateCategory(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').pop() ?? ''
  if (!id) return errorResponse(422, 'Category id is required.')

  const { data: existing } = await supabase.from('categories').select('id').eq('id', id).single()
  if (!existing) return errorResponse(404, 'Category not found.')

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}

  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) return errorResponse(422, 'Name must be a non-empty string.')
    patch.name = body.name.trim()
  }
  if (body.description !== undefined && typeof body.description === 'string') patch.description = body.description
  if (body.icon !== undefined && typeof body.icon === 'string') patch.icon = body.icon.trim() || null
  if (body.color !== undefined && typeof body.color === 'string') patch.color = body.color.trim() || null
  if (body.slug !== undefined) {
    if (typeof body.slug !== 'string' || !body.slug.trim()) return errorResponse(422, 'Slug must be a non-empty string.')
    const newSlug = slugify(body.slug)
    if (!newSlug) return errorResponse(422, 'A valid slug is required.')
    const { count } = await supabase.from('categories').select('id', { count: 'exact', head: true }).eq('slug', newSlug).neq('id', id)
    if ((count ?? 0) > 0) return errorResponse(409, 'A category with this slug already exists.')
    patch.slug = newSlug
  }

  if (Object.keys(patch).length === 0) return errorResponse(422, 'No fields to update.')

  const { data, error } = await supabase.from('categories').update(patch).eq('id', id).select('*').single()
  if (error) {
    if (/duplicate key/i.test(error.message)) return errorResponse(409, 'A category with this slug already exists.')
    return errorResponse(500, 'Failed to update category: ' + error.message)
  }

  return json({ category: mapCategory(data as CategoryRow) })
}

export async function handleAdminDeleteCategory(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').pop() ?? ''
  if (!id) return errorResponse(422, 'Category id is required.')

  const { data: existing } = await supabase.from('categories').select('id').eq('id', id).single()
  if (!existing) return errorResponse(404, 'Category not found.')

  const { count } = await supabase.from('courses').select('id', { count: 'exact', head: true }).eq('category_id', id)
  if ((count ?? 0) > 0) return errorResponse(409, 'This category has courses and cannot be deleted.')

  const { error } = await supabase.from('categories').delete().eq('id', id)
  if (error) return errorResponse(500, 'Failed to delete category: ' + error.message)

  return new Response(null, { status: 204, headers: corsHeaders })
}
