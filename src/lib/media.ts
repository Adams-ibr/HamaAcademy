import DOMPurify from 'dompurify'

/**
 * Lesson content is written by instructors and shown to every learner, so it is
 * treated as untrusted: video links and HTML both go through the checks here.
 */

import { parseUrl, parseVideoUrl, safeHttpsUrl } from './videoUrl.ts'
export { parseVideoUrl, safeHttpsUrl } from './videoUrl.ts'
export type { VideoSource } from './videoUrl.ts'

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
