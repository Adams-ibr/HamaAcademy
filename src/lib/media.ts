import DOMPurify from 'dompurify'

/**
 * Lesson content is written by instructors and shown to every learner, so it is
 * treated as untrusted: video links and HTML both go through the checks here.
 */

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

function parseUrl(raw?: string | null): URL | null {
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

const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'mark', 'small',
  'ul', 'ol', 'li', 'details', 'summary', 'blockquote', 'pre', 'code', 'a', 'img', 'figure', 'figcaption', 'video', 'audio', 'source', 'iframe',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'
]
// No class, id or name: utility classes could overlay the page, ids could shadow page globals.
const ALLOWED_ATTR = ['open', 'href', 'src', 'alt', 'title', 'width', 'height', 'style', 'controls', 'type', 'colspan', 'rowspan', 'start', 'target', 'rel']

// Layout-breaking properties such as position are left out so content cannot cover the page.
const ALLOWED_STYLES = /^(max-|min-)?(width|height)$|^(border-radius|text-align|color|background-color|font-weight|font-style|text-decoration)$/

function cleanStyle(value: string): string {
  return value
    .split(';')
    .map((rule) => rule.split(':').map((x) => x.trim()))
    .filter((rule) => rule.length === 2 && ALLOWED_STYLES.test(rule[0].toLowerCase()) && /^[\w#%.,\s-]+$/.test(rule[1]))
    .map((rule) => rule.join(':'))
    .join(';')
}

type Purifier = ReturnType<typeof DOMPurify>

// A private instance, so these hooks do not affect any other use of DOMPurify.
// Created on first use because it needs a DOM.
let instance: Purifier | undefined

function getPurifier(): Purifier {
  if (instance) return instance
  const purifier = DOMPurify(window)

  purifier.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName === 'style') {
      data.attrValue = cleanStyle(data.attrValue)
      if (!data.attrValue) data.keepAttr = false
    }
  })

  purifier.addHook('afterSanitizeAttributes', (node) => {
    switch (node.nodeName) {
      case 'IFRAME': {
        const video = parseVideoUrl(node.getAttribute('src'))
        if (video?.kind !== 'embed') {
          node.remove()
          return
        }
        node.setAttribute('src', video.url)
        node.setAttribute('allow', 'fullscreen; picture-in-picture; encrypted-media')
        node.setAttribute('allowfullscreen', '')
        node.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups')
        break
      }
      case 'A':
        if (/^(https?|mailto|tel):$/.test(parseUrl(node.getAttribute('href'))?.protocol ?? '')) {
          node.setAttribute('target', '_blank')
          node.setAttribute('rel', 'noopener noreferrer')
        } else {
          node.removeAttribute('href')
        }
        break
      case 'IMG':
      case 'VIDEO':
      case 'AUDIO':
      case 'SOURCE': {
        const src = node.getAttribute('src')
        const inlineImage = node.nodeName === 'IMG' && /^data:image\/(png|jpe?g|gif|webp);/i.test(src ?? '')
        if (src && !inlineImage && !safeHttpsUrl(src)) node.removeAttribute('src')
        break
      }
    }
  })

  instance = purifier
  return purifier
}

export function sanitizeLessonHtml(html?: string | null): string {
  return getPurifier().sanitize(html ?? '', { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false })
}
