export type VideoSource =
  | { kind: 'embed'; url: string }
  | { kind: 'file'; url: string; mime?: string }

const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']
const VIMEO_HOSTS = ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

const MEDIA_MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', m3u8: 'application/x-mpegURL',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg'
}

export function parseUrl(raw?: string | null): URL | null {
  try {
    return new URL((raw ?? '').trim())
  } catch {
    return null
  }
}

/** Returns the URL only if it is an absolute https link. */
export function safeHttpsUrl(raw?: string | null): string | null {
  const url = parseUrl(raw)
  return url && url.protocol === 'https:' && !url.username && !url.password ? url.href : null
}

function youTubeId(url: URL): string | null {
  const parts = url.pathname.split('/').filter(Boolean)
  const id = url.hostname === 'youtu.be'
    ? parts[0]
    : ['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : url.searchParams.get('v')
  return id && YOUTUBE_ID.test(id) ? id : null
}

/** Turns a lesson video link into something safe to play, or null if it is not a supported source. */
export function parseVideoUrl(raw?: string | null): VideoSource | null {
  const url = parseUrl(raw)
  if (!url || url.protocol !== 'https:' || url.username || url.password) return null

  if (url.hostname === 'youtu.be' || YOUTUBE_HOSTS.includes(url.hostname)) {
    const id = youTubeId(url)
    return id ? { kind: 'embed', url: `https://www.youtube.com/embed/${id}?rel=0` } : null
  }

  if (VIMEO_HOSTS.includes(url.hostname)) {
    const match = url.pathname.match(/\/(\d+)(?:\/([0-9a-f]+))?\/?$/i)
    if (!match) return null
    // Unlisted Vimeo videos need their privacy hash to play.
    const hash = match[2] ?? url.searchParams.get('h')
    const query = hash && /^[0-9a-f]+$/i.test(hash) ? `?h=${hash}` : ''
    return { kind: 'embed', url: `https://player.vimeo.com/video/${match[1]}${query}` }
  }

  const safe = safeHttpsUrl(raw)
  if (!safe) return null
  const mime = MEDIA_MIME[url.pathname.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '']
  // Files uploaded through Course Studio can have no extension.
  const isUpload = url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/storage/v1/object/')
  return mime || isUpload ? { kind: 'file', url: safe, mime } : null
}
