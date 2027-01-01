// Pure rules for course covers and lesson content. Nothing here is given the student's token.
import { t } from './i18n.ts'

export type Cover = { kind: 'image'; uri: string } | { kind: 'svg'; xml: string } | { kind: 'none' }

/** Without a viewBox an SVG keeps its own size instead of filling the card. */
function withViewBox(xml: string) {
  const root = /<svg\b[^>]*>/i.exec(xml)?.[0]
  if (!root || /\bviewBox\s*=/.test(root)) return xml
  const width = /\bwidth\s*=\s*["']([\d.]+)/.exec(root)?.[1]
  const height = /\bheight\s*=\s*["']([\d.]+)/.exec(root)?.[1]
  return width && height ? xml.replace(root, root.replace(/^<svg/i, `<svg viewBox="0 0 ${width} ${height}"`)) : xml
}

const size = /^[1-9]\d{0,4}(?:\.\d{1,4})?%?$/
const place = /^-?\d{1,5}(?:\.\d{1,4})?%?$/
const share = /^(?:0|1|0?\.\d{1,4})$/
const colour = /^(?:#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})|white|black|none|url\(#[\w-]{1,40}\))$/i
const lettering = { x: place, y: place, dx: place, dy: place, fill: colour, opacity: share, 'fill-opacity': share, 'font-size': size,
  'font-family': /^[\w ,'-]{1,80}$/, 'font-weight': /^(?:normal|bold|[1-9]00)$/, 'text-anchor': /^(?:start|middle|end)$/ }
/** All that the course editor draws with. The native renderer closes the app on a value it cannot read. */
const drawn: Record<string, Record<string, RegExp>> = {
  svg: { xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/, width: /^[1-9]\d{0,4}$/, height: /^[1-9]\d{0,4}$/, viewBox: /^-?\d{1,5} -?\d{1,5} [1-9]\d{0,4} [1-9]\d{0,4}$/ },
  defs: {},
  linearGradient: { id: /^[\w-]{1,40}$/, x1: place, y1: place, x2: place, y2: place },
  stop: { offset: place, 'stop-color': /^#(?:[\da-f]{3}|[\da-f]{6})$/i, 'stop-opacity': share },
  rect: { x: place, y: place, width: size, height: size, rx: size, ry: size, fill: colour, opacity: share, 'fill-opacity': share },
  text: lettering, tspan: lettering
}
const largestCover = 20000

/** Covers come from instructors, so only the shapes above are drawn, and only when every value is a known one. */
function isDrawable(xml: string) {
  if (xml.length > largestCover) return false
  const open: string[] = []
  let count = 0, at = 0
  for (const match of xml.trim().matchAll(/<(\/?)([a-z]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*(\/?)>|[^<>]+/gi)) {
    if (match.index !== at) return false
    at += match[0].length
    const [whole, closing, name, attributes, empty] = match
    if (!name) {
      if (whole.trim() && !/^(?:text|tspan)$/.test(open[open.length - 1] ?? '')) return false
      continue
    }
    if (closing) {
      if (attributes || empty || open.pop() !== name) return false
      continue
    }
    if (!Object.hasOwn(drawn, name) || ++count > 60 || (name === 'svg') !== (count === 1) || (count > 1 && !open.length)) return false
    for (const [, key, double, single] of attributes.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      if (!Object.hasOwn(drawn[name], key) || !drawn[name][key].test(double ?? single)) return false
    }
    if (!empty) open.push(name)
  }
  return count > 0 && !open.length && at === xml.trim().length
}

/** atob gives bytes, and Hausa letters take two of them. */
const base64Text = (value: string) =>
  decodeURIComponent(atob(value).replace(/[\s\S]/g, byte => `%${byte.charCodeAt(0).toString(16).padStart(2, '0')}`))

export function coverSource(thumbnail?: string | null): Cover {
  const value = thumbnail?.trim() ?? ''
  if (/^https:\/\//i.test(value) || /^data:image\/(?:png|jpe?g|webp|gif)[;,]/i.test(value)) return { kind: 'image', uri: value }
  const svg = /^data:image\/svg\+xml((?:;[^,]*)?),/i.exec(value)
  if (!svg || value.length > largestCover * 6) return { kind: 'none' }
  try {
    const payload = value.slice(svg[0].length)
    const xml = /;base64/i.test(svg[1]) ? base64Text(payload) : decodeURIComponent(payload)
    return isDrawable(xml) ? { kind: 'svg', xml: withViewBox(xml.trim()) } : { kind: 'none' }
  } catch { return { kind: 'none' } }
}

export function minutes(value?: number) {
  const total = Math.round(value ?? 0)
  if (total < 1) return ''
  const hours = Math.floor(total / 60), rest = total % 60
  if (!hours) return t('common.minutes', { minutes: rest })
  return rest ? t('common.hoursMinutes', { hours, minutes: rest }) : t('common.hours', { hours })
}

export type Video =
  | { kind: 'embed'; url: string }
  | { kind: 'file'; url: string }
  | { kind: 'unsupported'; reason: 'missing' | 'invalid' | 'insecure' | 'youtube' | 'vimeo'; open?: string }

const youtube = /^(?:(?:www|m|music)\.)?youtube\.com$|^(?:www\.)?youtube-nocookie\.com$/
const vimeo = /^(?:www\.|player\.)?vimeo\.com$/

/** YouTube and Vimeo play in a frame. Any other https link is tried in the native player. */
export function parseVideo(raw?: string): Video {
  const value = raw?.trim()
  if (!value) return { kind: 'unsupported', reason: 'missing' }
  let url: URL
  try { url = new URL(value) } catch { return { kind: 'unsupported', reason: 'invalid' } }
  if (url.protocol !== 'https:') return {
    kind: 'unsupported', reason: 'insecure',
    open: url.protocol === 'http:' ? value : undefined
  }
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  if (host === 'youtu.be' || youtube.test(host)) {
    const id = host === 'youtu.be' ? parts[0] : parts[0] === 'watch' ? url.searchParams.get('v') :
      ['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : ''
    if (id && /^[\w-]{11}$/.test(id)) return { kind: 'embed', url: `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` }
    return { kind: 'unsupported', reason: 'youtube', open: value }
  }
  if (vimeo.test(host)) {
    const match = /^\/(?:video\/)?(\d+)(?:\/(\w+))?/.exec(url.pathname)
    const hash = match?.[2] ?? url.searchParams.get('h')
    if (match) return { kind: 'embed', url: `https://player.vimeo.com/video/${match[1]}${hash ? `?h=${encodeURIComponent(hash)}` : ''}` }
    return { kind: 'unsupported', reason: 'vimeo', open: value }
  }
  return { kind: 'file', url: url.href }
}

const block = 'address|article|aside|audio|blockquote|caption|center|col|colgroup|dd|details|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|iframe|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul|video'
const inline = 'a|abbr|b|br|cite|code|del|em|font|i|img|ins|kbd|label|mark|picture|q|s|samp|small|source|span|strike|strong|sub|sup|time|track|u|var|wbr'
// Attributes stop at the next bracket. Reading on to the end from every bracket froze the app on a long broken lesson.
const tag = (names: string, flags = 'i') => new RegExp(`</?(?:${names})(?:\\s[^<>]*)?/?>`, flags)
const anyTag = tag(`${block}|${inline}`)
const blockTag = tag(block)

/** Lessons are plain text unless the course editor added markup. `List<String>` is not markup. */
export const isHtml = (content: string) => anyTag.test(content)

const named: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', bull: '•', middot: '·',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°',
  times: '×', divide: '÷', plusmn: '±', frac12: '½', euro: '€', pound: '£', larr: '←', rarr: '→', le: '≤', ge: '≥', ne: '≠'
}

/** One pass, so `&amp;lt;` becomes the text `&lt;` and not a bracket. */
export function decodeEntities(value: string) {
  return value.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z][a-z\d]*));/gi, (whole, decimal, hex, name) => {
    if (name) return Object.hasOwn(named, name) ? named[name] : whole
    const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

export const paragraphs = (content: string) =>
  decodeEntities(content.replace(/\r\n?/g, '\n')).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)

const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** No scripts, forms or plugins run, and only YouTube and Vimeo may be framed. */
const policy = ["default-src 'none'", "style-src 'unsafe-inline'", 'img-src https: data:', 'media-src https:',
  'frame-src https://www.youtube-nocookie.com https://player.vimeo.com', "base-uri 'none'", "form-action 'none'"].join('; ')

/** Android 10 may still have the WebView it came with, Chrome 74, which knows neither `aspect-ratio` nor `inset`. */
const styles = (dark: boolean) => `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:${dark ? '#07120E' : '#F2EDDF'};color:${dark ? '#C7D8CE' : '#1F3A2E'};font:16px/1.65 system-ui,sans-serif;overflow-wrap:break-word}
.article{padding:4px 18px 28px}.player{background:#000;height:100vh;overflow:hidden}.player iframe{display:block;width:100%;height:100vh;border:0}
h1,h2,h3,h4{color:${dark ? '#F5F8F4' : '#0F2D23'};line-height:1.3;margin:1.4em 0 .5em}h1{font-size:24px}h2{font-size:20px}h3,h4{font-size:18px}
p{margin:0 0 1em}ul,ol{padding-left:1.4em;margin:0 0 1em}li{margin:.3em 0}a{color:${dark ? '#6FD3A0' : '#007A4E'};font-weight:700}
img,video{max-width:100%;height:auto;border-radius:12px}figure{margin:1.2em 0}figcaption{color:${dark ? '#9FB2A9' : '#4A6054'};font-size:14px;margin-top:6px}
pre{overflow-x:auto;background:${dark ? '#123025' : '#E5F2EA'};border-radius:12px;padding:14px;font-size:14px}
blockquote{margin:1em 0;padding:4px 16px;background:${dark ? '#123025' : '#E5F2EA'};border-radius:12px}
table{border-collapse:collapse;display:block;overflow-x:auto}td,th{border:1px solid ${dark ? '#253D33' : '#D8D2C1'};padding:8px}
.embed{position:relative;width:100%;height:0;padding-bottom:56.25%;margin:1.2em 0;border-radius:12px;overflow:hidden;background:#000}
.embed iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}`

const page = (kind: string, body: string, dark = false) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${styles(dark)}</style></head><body class="${kind}">${body}</body></html>`

const frame = (url: string) =>
  `<iframe src="${attribute(url)}" title="${attribute(t('lesson.videoTitle'))}" allow="encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`

/** Instructors paste ordinary watch links into frames, which video sites refuse to show. */
const frames = (html: string) => html.replace(/<iframe\b([^<>]*)>(?:[^<]*<\/iframe\s*>)?/gi, (_all, attributes: string) => {
  const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes)
  const url = decodeEntities(src?.[1] ?? src?.[2] ?? src?.[3] ?? '')
  const video = parseVideo(url)
  if (video.kind === 'embed') return `<div class="embed">${frame(video.url)}</div>`
  return /^https?:\/\//i.test(url) ? `<p><a href="${attribute(url)}">${attribute(t('lesson.openContent'))}</a></p>` : ''
})

/** Only the players need scripts. */
export const hasPlayer = (html: string) => /<iframe\b/i.test(html)

export const playerPage = (url: string) => page('player', frame(url))

export function articlePage(content: string, dark = false) {
  const cleaned = content.replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<\/?(?:script|style|meta|base|link|object|embed|form|input|button|html|head|body)\b[^<>]*>/gi, '')
  const safe = frames(cleaned)
    // A bracket that does not open a known tag is text, such as List<String>.
    .replace(new RegExp(`<(?!/?(?:${block}|${inline})(?:\\s[^<>]*)?/?>)`, 'gi'), '&lt;')
    // Pasted markup is often wrapped in the middle of a tag.
    .replace(/<[^<>]*>/g, whole => whole.replace(/\s*\n\s*/g, ' '))
  // The editor puts markup between plain lines, so the lines without any become paragraphs.
  return page('article', /<pre[\s>]/i.test(safe) ? safe :
    safe.split('\n').map(line => line.trim() && !blockTag.test(line) ? `<p>${line}</p>` : line).join('\n'), dark)
}

/** Uploaded files get a new signature on every load. This is what stays the same. */
export const unsigned = (value: string) => value.replace(/(\/storage\/v1\/object\/sign\/[^\s"'<>?]+)\?[^\s"'<>]*/g, '$1')

/** The current link for an uploaded file, given the one from an older copy of the lesson. */
export function resign(url: string, lesson: { content?: string; videoUrl?: string; resourceUrl?: string }) {
  const target = unsigned(url)
  if (target === url) return url
  const text = [lesson.content, lesson.videoUrl, lesson.resourceUrl].join('\n')
  const fresh = text.match(/https:\/\/[^\s"'<>]+\/storage\/v1\/object\/sign\/[^\s"'<>]+/g) ?? []
  return fresh.map(decodeEntities).find(link => unsigned(link) === target) ?? url
}

/** Only these leave the app. Links to other schemes in a lesson or a payment page are ignored. */
export const isExternal = (url: string) => /^(?:https?:\/\/|mailto:|tel:)/i.test(url)

const blockedRedirect = /^(?:javascript|file|data|vbscript|blob|content|about|chrome|chrome-extension|resource|jar|view-source|android\.resource|ws|wss):/i
const unsafeInside = /(?:^|[#;?&/=:])(?:javascript|file|data|vbscript|blob|content)\s*:/i

/** Payment pages need bank apps (and Android intent links), while script, file and data URLs must never leave. */
export function isSafeRedirect(raw: string) {
  const url = raw.trim()
  if (!url || /[\u0000-\u001f\u007f\s]/.test(url)) return false
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(url)
  if (!match || blockedRedirect.test(url)) return false
  const scheme = match[1].toLowerCase()
  if (scheme === 'https' || scheme === 'http') {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'https:' || parsed.protocol === 'http:'
    } catch { return false }
  }
  if (scheme === 'intent') return !unsafeInside.test(url)
  return /^[a-z][a-z0-9+.-]*:\S+$/i.test(url)
}
