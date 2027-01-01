import { supabase } from './runtime.ts'

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024
export const MAX_AVATAR_BASE64 = Math.ceil(MAX_AVATAR_BYTES / 3) * 4

export type ImageFormat = 'png' | 'jpg' | 'gif' | 'webp'

const AVATAR_PREFIX = '/storage/v1/object/public/avatars/'
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/x-matroska'])
const COURSE_MEDIA_MIMES = new Set([...IMAGE_MIMES, ...VIDEO_MIMES, 'application/pdf'])

function hasBytes(bytes: Uint8Array, offset: number, sig: number[]): boolean {
  if (bytes.length < offset + sig.length) return false
  for (let i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false
  return true
}

function hasAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false
  for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false
  return true
}

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (hasBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (hasBytes(bytes, 0, [0xff, 0xd8, 0xff])) return 'jpg'
  if (hasAscii(bytes, 0, 'GIF87a') || hasAscii(bytes, 0, 'GIF89a')) return 'gif'
  if (hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WEBP')) return 'webp'
  return null
}

export function avatarFormatMatches(declared: string, bytes: Uint8Array): boolean {
  const expected = declared === 'jpeg' || declared === 'jpg' ? 'jpg' : declared
  const actual = detectImageFormat(bytes)
  return actual !== null && actual === expected
}

export function avatarObjectPath(url: string | null | undefined): string | null {
  if (!url) return null
  const index = url.indexOf(AVATAR_PREFIX)
  if (index === -1) return null
  const raw = url.slice(index + AVATAR_PREFIX.length).split('?')[0]
  if (!raw) return null
  try { return decodeURIComponent(raw) } catch { return raw }
}

export async function removeAvatarObject(url: string | null | undefined): Promise<void> {
  const path = avatarObjectPath(url)
  if (!path) return
  try {
    const { error } = await supabase.storage.from('avatars').remove([path])
    if (error) console.error('[AVATAR_CLEANUP_FAILED]', error.message)
  } catch (error) {
    console.error('[AVATAR_CLEANUP_FAILED]', (error as Error).message)
  }
}

export function normalizeMediaMime(value: unknown): string {
  const mime = typeof value === 'string' ? value.toLowerCase().split(';')[0].trim() : ''
  return mime === 'image/jpg' ? 'image/jpeg' : mime
}

export function isAllowedCourseMedia(mime: string): boolean {
  return COURSE_MEDIA_MIMES.has(mime)
}

export function isCourseVideo(mime: string): boolean {
  return VIDEO_MIMES.has(mime)
}

export function courseMediaMagicMatches(mime: string, bytes: Uint8Array): boolean {
  if (IMAGE_MIMES.has(mime)) {
    const expected = mime === 'image/jpeg' ? 'jpg' : mime.slice('image/'.length)
    return detectImageFormat(bytes) === expected
  }
  if (mime === 'application/pdf') return hasAscii(bytes, 0, '%PDF-')
  if (mime === 'video/mp4' || mime === 'video/quicktime') return hasAscii(bytes, 4, 'ftyp')
  if (mime === 'video/webm' || mime === 'video/x-matroska') return hasBytes(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])
  if (mime === 'video/ogg') return hasAscii(bytes, 0, 'OggS')
  return false
}
