import { PAYSTACK_PUBLIC_KEY, errorResponse, failure, json, readBody, supabase } from './runtime.ts'
import { requireAdmin } from './identity.ts'

// ---------------------------------------------------------------------------
// Admin: settings
// ---------------------------------------------------------------------------

interface SettingsRow {
  platform_name: string
  support_email: string
  default_currency: string
  instructor_share: number
  primary_color: string
  tagline: string
  refund_window_days: number
  passing_score: number
  welcome_email: boolean
  completion_email: boolean
  assignment_reminders: boolean
  weekly_digest: boolean
  updated_at: string
}

function mapSettings(s: SettingsRow) {
  return {
    platformName: s.platform_name,
    supportEmail: s.support_email,
    defaultCurrency: s.default_currency,
    instructorShare: s.instructor_share,
    primaryColor: s.primary_color,
    tagline: s.tagline,
    refundWindowDays: s.refund_window_days,
    passingScore: s.passing_score,
    welcomeEmail: s.welcome_email,
    completionEmail: s.completion_email,
    assignmentReminders: s.assignment_reminders,
    weeklyDigest: s.weekly_digest,
    paymentProvider: 'paystack',
    updatedAt: s.updated_at
  }
}

export async function loadSettings(): Promise<SettingsRow | null> {
  const { data, error } = await supabase.from('platform_settings').select('*').eq('id', true).maybeSingle()
  if (error || !data) return null
  return data as SettingsRow
}

export async function handleAdminGetSettings(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard
  const settings = await loadSettings()
  if (!settings) return errorResponse(500, 'Platform settings are not configured.')
  return json({ settings: { ...mapSettings(settings), paystackPublicKey: PAYSTACK_PUBLIC_KEY } })
}

export async function handleAdminUpdateSettings(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}
  if (typeof body.platformName === 'string' && body.platformName.trim()) patch.platform_name = body.platformName.trim()
  if (typeof body.supportEmail === 'string') patch.support_email = body.supportEmail.trim()
  if (typeof body.defaultCurrency === 'string' && body.defaultCurrency.trim()) patch.default_currency = body.defaultCurrency.trim()
  if (body.instructorShare !== undefined && typeof body.instructorShare === 'number') patch.instructor_share = Math.min(100, Math.max(0, Math.round(body.instructorShare)))
  if (typeof body.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primaryColor)) patch.primary_color = body.primaryColor
  if (typeof body.tagline === 'string') patch.tagline = body.tagline.trim()
  if (body.refundWindowDays !== undefined && typeof body.refundWindowDays === 'number') patch.refund_window_days = Math.max(0, Math.round(body.refundWindowDays))
  if (body.passingScore !== undefined && typeof body.passingScore === 'number') patch.passing_score = Math.min(100, Math.max(0, Math.round(body.passingScore)))
  if (typeof body.welcomeEmail === 'boolean') patch.welcome_email = body.welcomeEmail
  if (typeof body.completionEmail === 'boolean') patch.completion_email = body.completionEmail
  if (typeof body.assignmentReminders === 'boolean') patch.assignment_reminders = body.assignmentReminders
  if (typeof body.weeklyDigest === 'boolean') patch.weekly_digest = body.weeklyDigest
  patch.updated_at = new Date().toISOString()

  if (Object.keys(patch).length <= 1) return json({ settings: mapSettings((await loadSettings()) as SettingsRow) })

  const { data, error } = await supabase
    .from('platform_settings')
    .update(patch)
    .eq('id', true)
    .select('*')
    .single()
  if (error) return failure(500, 'SETTINGS_SAVE_FAILED', 'Failed to save settings.', error)
  return json({ settings: mapSettings(data as SettingsRow) })
}

export async function handlePublicSettings(req: Request): Promise<Response> {
  const { data, error } = await supabase.from('platform_settings').select('*').eq('id', true).maybeSingle()
  if (error) return failure(500, 'SETTINGS_LOAD_FAILED', 'Failed to load settings.', error)
  if (!data) return errorResponse(500, 'Platform settings are not configured.')
  const settings = data as SettingsRow
  return json({
    settings: {
      platformName: settings.platform_name,
      tagline: settings.tagline,
      primaryColor: settings.primary_color,
      supportEmail: settings.support_email,
      defaultCurrency: settings.default_currency,
      paystackPublicKey: PAYSTACK_PUBLIC_KEY
    }
  })
}
