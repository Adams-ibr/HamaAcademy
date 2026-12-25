import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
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

test('every key used on a page exists', () => {
  const missing = []
  for (const dir of ['src/pages', 'src/components', 'src/layouts', 'src/lib']) {
    for (const file of readdirSync(dir).filter(name => /\.tsx?$/.test(name) && name !== 'data.ts')) {
      for (const [, key] of readFileSync(`${dir}/${file}`, 'utf8').matchAll(/\bt\(\s*['"]([\w.]+)['"]/g)) {
        // AdminInstructors passes its English text as the default value.
        if (key.startsWith('adminInstructors.')) continue
        if (!(key in locales.en) && !(`${key}_other` in locales.en)) missing.push(`${file}: ${key}`)
      }
    }
  }
  assert.deepEqual(missing, [])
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
