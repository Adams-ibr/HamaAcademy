import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { courseLanguageCode } from '../src/lib/i18n/languages.ts'
import { formatDuration, formatPrice, greetingKey, isWebLink, safeNext, timeAgoParts } from '../src/lib/utils.ts'

const flat = (value, path = '') => typeof value === 'string'
  ? { [path]: value }
  : Object.assign({}, ...Object.entries(value).map(([key, child]) => flat(child, path ? `${path}.${key}` : key)))
const locales = Object.fromEntries(await Promise.all(['en', 'ha', 'pcm', 'yo', 'ig'].map(async code =>
  [code, flat((await import(`../src/lib/i18n/resources/${code}.ts`)).default)])))
const placeholders = text => (text.match(/{{\s*\w+\s*}}/g) ?? []).sort().join()

test('every language has the same keys and placeholders', () => {
  for (const [code, strings] of Object.entries(locales)) {
    assert.deepEqual(Object.keys(strings).sort(), Object.keys(locales.en).sort(), code)
    for (const [key, text] of Object.entries(strings)) assert.equal(placeholders(text), placeholders(locales.en[key]), `${code} ${key}`)
  }
})

test('no text with a placeholder is shown without its value', () => {
  for (const file of readdirSync('src', { recursive: true }).filter(name => name.endsWith('.tsx'))) {
    for (const [, key] of readFileSync(`src/${file}`, 'utf8').matchAll(/\bt\('([\w.]+)'\)/g)) assert.equal(placeholders(locales.en[key] ?? ''), '', `${file} ${key}`)
  }
})

// Values that fill the gap in keys built from a template. Every other gap must match at least one key.
const TEMPLATE_VALUES = {
  'admin.status_': ['draft', 'pending', 'approved', 'published', 'archived'],
  'admin.role_': ['student', 'instructor', 'admin', 'support'],
  'cards.level_': ['beginner', 'intermediate', 'advanced'],
  'instrCourses.untitled': ['Section', 'Lesson', 'Assessment', 'Question'],
  'instrCourses.lessonType': ['Video', 'Article', 'Pdf', 'Audio', 'Quiz', 'Assignment', 'Exam', 'Project'],
  'instrCourses.qtype': ['Mc', 'Multi', 'Truefalse', 'Short', 'Essay', 'Fill'],
  'common.': ['durationMinutes', 'durationHours', 'durationHoursMinutes', 'justNow', 'minutesAgo', 'hoursAgo', 'daysAgo', 'monthsAgo', 'yearsAgo', 'goodMorning', 'goodAfternoon', 'goodEvening']
}

function missingKeys(source) {
  const exists = key => key in locales.en || `${key}_other` in locales.en
  const sections = [...new Set(Object.keys(locales.en).map(key => key.split('.')[0]))].join('|')
  // Any quoted "section.key" counts, so both sides of a ternary and keys kept in a list are covered.
  const quoted = [...source.matchAll(new RegExp(`(['"\`])((?:${sections})(?:\\.\\w+)+)\\1`, 'g'))].map(m => m[2])
  const called = [...source.matchAll(/\bt\(\s*(['"])([\w.]+)\1/g)].map(m => m[2])
  const missing = [...quoted.filter(key => !key.endsWith('.com')), ...called].filter(key => !exists(key))
  for (const [, before, rest] of source.matchAll(new RegExp(`\`((?:${sections})\\.[\\w.]*)\\$\\{([^\`]*)\``, 'g'))) {
    const after = /\}([\w.]*)$/.exec(rest)?.[1] ?? ''
    if (TEMPLATE_VALUES[before]) missing.push(...TEMPLATE_VALUES[before].map(value => before + value + after).filter(key => !exists(key)))
    else if (!Object.keys(locales.en).some(key => key.startsWith(before) && key.endsWith(after) && key.length > before.length + after.length)) missing.push(`${before}*${after}`)
  }
  return missing
}

test('every key used on a page exists', () => {
  const missing = []
  for (const dir of ['src/pages', 'src/components', 'src/layouts', 'src/lib']) {
    for (const file of readdirSync(dir).filter(name => /\.tsx?$/.test(name) && name !== 'data.ts')) {
      missing.push(...missingKeys(readFileSync(`${dir}/${file}`, 'utf8')).map(key => `${file}: ${key}`))
    }
  }
  assert.deepEqual(missing, [])
})

test('the key check sees ternaries, lists and templates', () => {
  assert.deepEqual(missingKeys("t(ok ? 'common.nope1' : 'common.nope2'); [{ label: 'nav.nope3' }]; t('zzz.nope4')"), ['common.nope1', 'common.nope2', 'nav.nope3', 'zzz.nope4'])
  assert.deepEqual(missingKeys('t(`nope.${x}`); t(`auth.zzz${x}`); t(`nav.${role}Dashboard`); t(`admin.status_${s}`)'), ['auth.zzz*'])
})

test('browser translation leaves the localized interface untouched', () => {
  const html = readFileSync('index.html', 'utf8')
  assert.match(html, /<html[^>]*\blang="ha"[^>]*\btranslate="no"/)
  assert.match(html, /<meta name="google" content="notranslate"/)
  assert.match(html, /<body[^>]*class="[^"]*\bnotranslate\b/)
})

test("a course's free-text language picks its locale", () => {
  assert.deepEqual(['Yorùbá', 'yoruba', 'HAUSA', 'Nigerian Pidgin', 'Igbo', 'ig', 'Hausa and English', 'French', '', undefined].map(courseLanguageCode),
    ['yo', 'yo', 'ha', 'pcm', 'ig', 'ig', 'ha', 'en', 'en', 'en'])
})

test('emailed links are described with the 24 hours the server gives them', () => {
  const identity = readFileSync('supabase/functions/auth/identity.ts', 'utf8')
  assert.match(identity, /EMAIL_TOKEN_TTL_MS = 24 \* 60 \* 60 \* 1000/)
  for (const [code, strings] of Object.entries(locales)) {
    for (const key of ['auth.register.checkEmailHint', 'auth.forgot.sentBody']) {
      assert.match(strings[key], /24/, `${code} ${key}`)
      assert.doesNotMatch(strings[key], /30|ọgbọ̀n/, `${code} ${key}`)
    }
  }
})

test('durations and prices take their words from the caller', () => {
  const label = (unit, { hours, minutes }) => `${unit}:${hours}:${minutes}`
  assert.equal(formatDuration(45, label), 'durationMinutes:0:45')
  assert.equal(formatDuration(120, label), 'durationHours:2:0')
  assert.equal(formatDuration(95, label), 'durationHoursMinutes:1:35')
  assert.equal(formatDuration(undefined, label), 'durationMinutes:0:0')
  assert.equal(formatPrice(0, 'Kyauta'), 'Kyauta')
})

test('elapsed time picks the largest whole unit', () => {
  const now = Date.parse('2026-12-25T12:00:00Z')
  const ago = seconds => timeAgoParts(new Date(now - seconds * 1000).toISOString(), now)
  assert.deepEqual(ago(59), { key: 'justNow', count: 0 })
  assert.deepEqual(ago(60), { key: 'minutesAgo', count: 1 })
  assert.deepEqual(ago(3600), { key: 'hoursAgo', count: 1 })
  assert.deepEqual(ago(86400 * 29), { key: 'daysAgo', count: 29 })
  assert.deepEqual(ago(86400 * 30), { key: 'monthsAgo', count: 1 })
  assert.deepEqual(ago(86400 * 360), { key: 'yearsAgo', count: 1 })
  assert.equal(timeAgoParts(undefined), null)
  assert.equal(timeAgoParts('not a date'), null)
  assert.deepEqual([11, 12, 17, 18].map(greetingKey), ['goodMorning', 'goodAfternoon', 'goodAfternoon', 'goodEvening'])
})

test('empty and placeholder addresses are not links', () => {
  for (const url of [undefined, null, '', ' ', '#', '/x', 'https://', 'javascript:alert(1)', 'mailto:a@b.test']) assert.equal(isWebLink(url), false, String(url))
  assert.equal(isWebLink('https://social.test/hama'), true)
})

test('login redirects reject other sites, encoded or not', () => {
  for (const next of ['//example.org', '/\\example.org', '%2F%2Fexample.org', '/%5Cexample.org', 'https:example.org', '/\t/example.org']) {
    assert.equal(safeNext(next), null, next)
    assert.equal(safeNext(encodeURIComponent(next)), null, next)
  }
})
