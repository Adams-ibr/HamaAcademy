import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

test('the edit dialog reassigns a course, and keeps a suspended owner unless changed', async t => {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'https://academy.test/', pretendToBeVisual: true })
  // jsdom does not implement the browser dialog API.
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  window.HTMLDialogElement.prototype.close = function () { this.open = false }
  const added = ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'Element', 'Node', 'SVGElement']
  const before = added.map(key => Object.getOwnPropertyDescriptor(globalThis, key))
  for (const key of added) Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true, writable: true })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.setItem('dha:token', 'admin')
  // Vite must pick the same react-router build that Node does, or the page cannot see this router.
  const vite = await createServer({ ssr: { resolve: { externalConditions: ['node', 'module-sync'] } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })

  const course = { id: 'c1', title: 'Course', categoryId: 'k', instructorId: 'gone', instructorName: 'Gone', price: 0, duration: 1, rating: 0, studentCount: 0, level: 'Beginner', status: 'draft' }
  const patches = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url, 'https://academy.test')
    if (init?.method === 'PATCH') { patches.push(JSON.parse(init.body)); return Response.json({ course }) }
    if (pathname.endsWith('/admin/courses')) return Response.json({ courses: [course], total: 1, page: 1, perPage: 20, hasMore: false })
    if (pathname.endsWith('/admin/instructors')) return Response.json({ instructors: [{ id: 'new', name: 'New owner' }] })
    if (pathname.endsWith('/admin/categories')) return Response.json({ categories: [{ id: 'k', name: 'K' }] })
    if (pathname.endsWith('/auth/me')) return Response.json({ user: { id: 'a', name: 'Admin', email: 'a@x.co', role: 'admin' } })
    return Response.json({ error: 'none' }, { status: 404 }) // a 401 would sign the admin out
  })

  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router')
  const { AppProvider } = await vite.ssrLoadModule('/src/lib/store.tsx')
  const { default: AdminCourses } = await vite.ssrLoadModule('/src/pages/AdminCourses.tsx')
  const root = createRoot(window.document.getElementById('root'))
  t.after(async () => {
    await act(async () => root.unmount())
    await vite.close()
    window.close()
    added.forEach((key, i) => before[i] ? Object.defineProperty(globalThis, key, before[i]) : delete globalThis[key])
  })
  const until = async find => {
    for (let i = 0; i < 100; i++) {
      const found = find()
      if (found) return found
      await act(() => new Promise(resolve => setTimeout(resolve, 20)))
    }
    assert.fail(`timed out: ${find}`)
  }
  const query = selector => window.document.querySelector(selector)
  const button = label => [...window.document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label || b.textContent.trim() === label)
  const { default: i18n } = await vite.ssrLoadModule('/src/lib/i18n')
  const save = async owner => {
    const count = patches.length
    await until(() => !query('#course-owner') && button(i18n.t('admin.editCourse')))
    await act(async () => button(i18n.t('admin.editCourse')).click())
    const select = await until(() => query('#course-owner'))
    assert.equal(select.value, 'gone')
    assert.deepEqual([...select.options].map(o => o.value), ['gone', 'new'])
    if (owner) await act(async () => { select.value = owner; select.dispatchEvent(new window.Event('change', { bubbles: true })) })
    await act(async () => button(i18n.t('admin.saveChanges')).click())
    await until(() => patches.length > count)
    return patches.at(-1)
  }

  await act(async () => root.render(createElement(MemoryRouter, null, createElement(AppProvider, null, createElement(AdminCourses)))))
  assert.equal('instructorId' in await save(), false, 'unchanged owner is not sent')
  assert.equal((await save('new')).instructorId, 'new')
})
