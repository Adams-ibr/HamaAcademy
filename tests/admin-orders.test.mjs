import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

test('any open refund can be settled by hand, with a note and a confirmation', async t => {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'https://academy.test/', pretendToBeVisual: true })
  const added = ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'Element', 'Node', 'SVGElement']
  const before = added.map(key => Object.getOwnPropertyDescriptor(globalThis, key))
  for (const key of added) Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true, writable: true })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.localStorage.setItem('dha:token', 'admin')
  // As in admin-courses.test.mjs: Vite must pick the same react-router build that Node does.
  const vite = await createServer({ ssr: { resolve: { externalConditions: ['node', 'module-sync'] } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })

  const order = (id, change) => ({ id, customerName: 'C', total: 10, status: 'refunded', paymentMethod: 'paystack', createdAt: '2026-01-01', items: [], needsAttention: false, ...change })
  const orders = [
    order('fresh', { refundStatus: 'pending' }),
    order('dashboard', { status: 'completed', refundStatus: 'pending' }),
    order('overdue', { refundStatus: 'pending', refundOverdue: true, needsAttention: true }),
    order('details', { refundStatus: 'needs_attention', needsAttention: true, refundFailedReason: 'Why it needs review' }),
    order('seen', { refundStatus: 'needs_attention' }),
    order('alert', { refundStatus: 'processed', refundAlert: 'failed_after_processed', needsAttention: true }),
    order('returned', { refundStatus: 'processed', refundedAmount: 10, refundAlert: 'failed_after_processed', needsAttention: true }),
    order('partial', { status: 'completed', refundStatus: 'partial', needsAttention: true }),
    order('settled', { refundStatus: 'processed' }),
    order('plain', { status: 'completed' })
  ]
  const sent = []
  let answer = () => Response.json({ order: {} }), loads = 0, listing
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url, 'https://academy.test')
    if (init?.method === 'POST') { sent.push([pathname.split('/orders/')[1], JSON.parse(init.body)]); return answer() }
    if (pathname.endsWith('/admin/orders')) { loads++; await listing; return Response.json({ orders }) }
    if (pathname.endsWith('/auth/me')) return Response.json({ user: { id: 'a', name: 'Admin', email: 'a@x.co', role: 'admin' } })
    return Response.json({ error: 'none' }, { status: 404 }) // a 401 would sign the admin out
  })

  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router')
  const { AppProvider, useApp } = await vite.ssrLoadModule('/src/lib/store.tsx')
  const { AdminOrders } = await vite.ssrLoadModule('/src/pages/Admin2.tsx')
  const { default: i18n } = await vite.ssrLoadModule('/src/lib/i18n')
  let shown = []
  const Toasts = () => { shown = useApp().toasts; return null }
  const root = createRoot(window.document.getElementById('root'))
  t.after(async () => {
    await act(async () => root.unmount())
    await vite.close()
    window.close()
    added.forEach((key, i) => before[i] ? Object.defineProperty(globalThis, key, before[i]) : delete globalThis[key])
  })
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(AppProvider, null, createElement(Toasts), createElement(AdminOrders)))))
  const row = id => [...window.document.querySelectorAll('tbody tr')].find(tr => tr.firstChild.textContent === id)
  for (let i = 0; i < 100 && !row('plain'); i++) await act(() => new Promise(resolve => setTimeout(resolve, 20)))

  const [refunded, failed, dismiss, refund] = ['markRefunded', 'markRefundFailed', 'dismissFlag', 'refund'].map(key => i18n.t(`admin2.${key}`))
  const labels = id => [...row(id).querySelectorAll('button')].map(b => b.textContent)
  for (const id of ['fresh', 'overdue', 'details', 'seen', 'alert']) assert.deepEqual(labels(id), [refunded, failed], id)
  assert.deepEqual(['dashboard', 'partial', 'returned', 'settled', 'plain'].map(labels), [[refund, refunded, failed], [refund, dismiss], [failed, dismiss], [], [refund]])
  assert.match(row('details').textContent, /Why it needs review/)

  let note, agreed, asked = []
  window.prompt = () => note
  window.confirm = text => { asked.push(text); return agreed }
  const click = (id, label) => act(async () => [...row(id).querySelectorAll('button')].find(b => b.textContent === label).click())
  for ([note, agreed] of [[null, true], ['  ', true], ['Seen', false]]) await click('fresh', refunded)
  assert.deepEqual([sent, asked.length], [[], 1], 'no note, or not confirmed')
  assert.ok(asked[0].includes(refunded) && asked[0].includes('Seen'))
  agreed = true
  // Locked until the list has been loaded again, so a second click cannot send the opposite.
  let release
  listing = new Promise(resolve => { release = resolve })
  await click('fresh', refunded)
  const disabled = id => [...row(id).querySelectorAll('button')].map(b => b.disabled)
  assert.deepEqual([disabled('fresh'), disabled('dashboard')], [[true, true], [false, false, false]])
  await click('fresh', failed)
  release()
  await act(() => new Promise(resolve => setTimeout(resolve, 20)))
  assert.deepEqual(disabled('fresh'), [false, false])
  await click('dashboard', failed)
  assert.deepEqual(sent, [['fresh/refund/resolve', { outcome: 'processed', note: 'Seen', expectedStatus: 'pending' }], ['dashboard/refund/resolve', { outcome: 'failed', note: 'Seen', expectedStatus: 'pending' }]])

  await click('returned', failed)
  assert.deepEqual(sent.at(-1), ['returned/refund/resolve', { outcome: 'failed', note: 'Seen', expectedStatus: 'processed', override: true }])
  assert.deepEqual(asked.map(text => text.includes(i18n.t('admin2.notReturnedConfirm'))), [false, false, false, true])

  answer = () => Response.json({ error: 'server text', code: 'REFUND_STATE_CHANGED' }, { status: 409 })
  const before409 = loads
  await click('fresh', failed)
  assert.equal(loads, before409 + 1, 'reloaded')
  assert.ok(shown.some(toast => toast.message === i18n.t('admin2.refundChanged')))
})
