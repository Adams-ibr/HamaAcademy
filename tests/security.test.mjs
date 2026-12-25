import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { parseVideoUrl, safeHttpsUrl, sanitizeLessonHtml } from '../src/lib/media.ts'
import { escapeHtml, formatAmount, formatDuration, formatPrice, printCertificate, safeNext } from '../src/lib/utils.ts'

globalThis.window = new JSDOM('').window

const signed = 'https://abc.supabase.co/storage/v1/object/sign/course-media/course/user/clip?token=ey.J-a_b'

test('sanitised lesson HTML never keeps executable content', () => {
  const attacks = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<IMG SRC="https://a.test/x.png" OnLoad="alert(1)">',
    '<svg onload=alert(1)><script>alert(1)</script></svg>',
    '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
    '<math href="javascript:alert(1)">x</math>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href="java\tscript:alert(1)">x</a>',
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" srcdoc="<script>alert(1)</script>" onload="alert(1)"></iframe>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<iframe src="data:text/html,<script>alert(1)</script>"></iframe>',
    '<details open ontoggle=alert(1)><summary>x</summary></details>',
    '<video src="javascript:alert(1)" onerror="alert(1)"><source onerror="alert(1)" src="data:text/html,x"></video>',
    '<object data="javascript:alert(1)"></object><embed src="javascript:alert(1)"><base href="https://evil.test/">',
    '<meta http-equiv="refresh" content="0;url=https://evil.test"><link rel=stylesheet href="https://evil.test/x.css">',
    '<form action="https://evil.test"><input name=password><button formaction="javascript:alert(1)">x</button></form>',
    '<img src="data:image/svg+xml,<svg onload=alert(1)>">',
    '<p style="background:url(javascript:alert(1));position:fixed;inset:0">x</p>',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>'
  ]
  for (const html of attacks) {
    const { document } = new JSDOM(sanitizeLessonHtml(html)).window
    const context = `${html} -> ${document.body.innerHTML}`
    assert.equal(document.querySelector('script,style,svg,math,object,embed,base,meta,link,form,input,button,noscript'), null, context)
    for (const node of document.body.querySelectorAll('*')) {
      for (const { name, value } of node.attributes) {
        assert.ok(!name.startsWith('on') && name !== 'srcdoc' && name !== 'class' && name !== 'id', context)
        assert.ok(!/^\s*(java\s*script|vbscript|data):/i.test(value), context)
        if (name === 'style') assert.ok(!/url|position|inset/.test(value), context)
      }
    }
  }
})

test('embedded frames are limited to YouTube and Vimeo over https', () => {
  const frame = src => new JSDOM(sanitizeLessonHtml(`<iframe src="${src}"></iframe>`)).window.document.querySelector('iframe')
  for (const src of [
    'https://youtube.com.evil.tld/embed/dQw4w9WgXcQ', 'https://evil.tld/youtube.com/embed/dQw4w9WgXcQ',
    'https://evil.tld/?u=https://www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.youtube.com@evil.tld/embed/dQw4w9WgXcQ',
    'http://www.youtube.com/embed/dQw4w9WgXcQ', '//www.youtube.com/embed/dQw4w9WgXcQ', '/admin', 'https://evil.tld/a.mp4'
  ]) assert.equal(frame(src), null, src)
  assert.equal(frame('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ').getAttribute('src'), 'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0')
  assert.ok(frame('https://player.vimeo.com/video/123456').hasAttribute('sandbox'))
})

test('content made in Course Studio survives sanitising', () => {
  const html = sanitizeLessonHtml(`<h2>Title</h2><ul><li><strong>a</strong></li></ul>
    <figure><img src="${signed}" alt="Pic" style="max-width:100%;height:auto;border-radius:12px"><figcaption>Cap</figcaption></figure>
    <video controls src="${signed}" style="width:100%;max-height:480px"></video>
    <details class="my-4 fixed inset-0"><summary><strong>Q</strong></summary><p class="mt-3">A</p></details>
    <p><a href="${signed}">PDF</a></p>`)
  const { document } = new JSDOM(html).window
  assert.equal(document.querySelector('img').getAttribute('src'), signed)
  assert.equal(document.querySelector('img').style.maxWidth, '100%')
  assert.equal(document.querySelector('video').getAttribute('src'), signed)
  assert.ok(document.querySelector('video').hasAttribute('controls'))
  assert.equal(document.querySelector('details summary strong').textContent, 'Q')
  assert.equal(document.querySelector('a').getAttribute('href'), signed)
  assert.equal(document.querySelector('a').getAttribute('rel'), 'noopener noreferrer')
  assert.equal(sanitizeLessonHtml(null), '')
})

test('video links accept known players and media files only', () => {
  const youtube = { kind: 'embed', url: 'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0' }
  for (const url of ['https://youtu.be/dQw4w9WgXcQ?t=3', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x',
    'HTTPS://YouTube.com/shorts/dQw4w9WgXcQ', ' https://m.youtube.com/watch?v=dQw4w9WgXcQ ']) {
    assert.deepEqual(parseVideoUrl(url), youtube, url)
  }
  assert.deepEqual(parseVideoUrl('https://vimeo.com/123456/abcdef12'), { kind: 'embed', url: 'https://player.vimeo.com/video/123456?h=abcdef12' })
  assert.deepEqual(parseVideoUrl('https://cdn.test/a/Clip.MP4?x=1'), { kind: 'file', url: 'https://cdn.test/a/Clip.MP4?x=1', mime: 'video/mp4' })
  assert.deepEqual(parseVideoUrl(signed), { kind: 'file', url: signed, mime: undefined })
  assert.equal(parseVideoUrl(signed.replace('clip?', 'clip.webm?')).mime, 'video/webm')
  for (const url of [
    '', undefined, null, 'not a url', 'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ', 'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>', 'blob:https://a.test/1', 'http://cdn.test/a.mp4', '//cdn.test/a.mp4',
    'https://youtube.com.evil.tld/watch?v=dQw4w9WgXcQ', 'https://evil.tld/youtube.com/watch?v=dQw4w9WgXcQ',
    'https://evil.tld/#youtu.be/dQw4w9WgXcQ', 'https://notvimeo.com/123456', 'https://www.youtube.com/watch?v=%22onload',
    'https://user:pass@cdn.test/a.mp4', 'https://supabase.co.evil.tld/storage/v1/object/sign/x', 'https://evil.tld/page.html'
  ]) assert.equal(parseVideoUrl(url), null, String(url))
  assert.equal(safeHttpsUrl('http://a.test/x.pdf'), null)
  assert.equal(safeHttpsUrl('https://a.test/x.pdf'), 'https://a.test/x.pdf')
})

test('login redirects stay on this site', () => {
  for (const next of ['/', '/checkout', '/checkout?reference=a%2Fb&x=1#top', '/courses?u=https://a.test//b']) assert.equal(safeNext(next), next)
  for (const next of [null, undefined, '', 'courses', '//host', '///host', '/\\host', '\\\\host', '/%2Fhost', '/%5Chost', '%2F%2Fhost', '%2f%2fhost',
    '/\t/host', '/%09/host', '/\n/host', ' //host', '/x/..//host', 'https://host', 'HTTPS://host', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', '/%']) {
    assert.equal(safeNext(next), null, String(next))
  }
})

test('certificate popup escapes names and titles', t => {
  assert.equal(escapeHtml(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;')
  assert.equal(escapeHtml(undefined), '')
  let written = ''
  t.mock.method(window, 'open', () => ({ document: { write: html => { written += html }, close() {} } }))
  const attack = '</title><img src=x onerror=alert(1)>'
  printCertificate({ title: attack, studentName: attack, verificationCode: attack, certId: attack, completionDate: '2026-12-01' })
  assert.ok(written.includes('&lt;img'))
  assert.ok(!written.includes('<img src=x'))
})

test('durations are minutes and zero amounts are not free', () => {
  assert.equal(formatDuration(45), '45 min')
  assert.equal(formatDuration(150), '2h 30m')
  assert.equal(formatPrice(0), 'Free')
  assert.match(formatAmount(0), /0$/)
  assert.equal(formatAmount(1500), formatPrice(1500))
})
