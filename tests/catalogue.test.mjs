import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { catalogueFilters, withFilters } from '../src/lib/catalogue.ts'

test('the address keeps every catalogue filter', () => {
  const chosen = { category: 'fasaha', term: 'ɗinki 50%', sort: 'price-asc', level: 'Beginner', price: 'paid', certOnly: true }
  const address = withFilters(new URLSearchParams(), chosen).toString()
  assert.deepEqual(catalogueFilters(new URLSearchParams(address)), { pathId: null, ...chosen })
  assert.equal(withFilters(new URLSearchParams(address), { term: '' }).get('sort'), 'price-asc', 'one change keeps the others')
  assert.equal(withFilters(new URLSearchParams(address), { category: 'all', term: '', sort: 'popular', level: 'all', price: 'all', certOnly: false }).toString(), '')
  const unknown = catalogueFilters(new URLSearchParams('sort=x&level=beginner&price=1'))
  assert.deepEqual([unknown.sort, unknown.level, unknown.price], ['popular', 'all', 'all'])
  const path = new URLSearchParams('path=p1')
  assert.equal(withFilters(path, { level: 'Beginner' }).get('path'), 'p1')
  assert.equal(withFilters(path, { category: 'fasaha' }).get('path'), null, 'a category leaves the learning path')
})

test('theme variables hold bare numbers, so colours wrap them in rgb()', () => {
  for (const file of readdirSync('src/pages')) {
    assert.doesNotMatch(readFileSync(`src/pages/${file}`, 'utf8'), /(?<!rgb\()var\(--/, file)
  }
})
