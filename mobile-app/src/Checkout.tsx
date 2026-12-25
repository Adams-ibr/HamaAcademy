import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Linking, StyleSheet, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WebView } from 'react-native-webview'
import { checkoutReturn, Client, origin, paymentPage, RequestError } from './api'
import type { Go } from './navigation'
import { Button, green, openExternal, s, useLeaveGuard } from './ui'

/** The unconfirmed payment of one student. It outlives the app until the server or the student settles it. */
export const paymentKey = (userId: string) => `hama.payment.${userId}`

type Paid = { order: { status: string; items: { courseId: string }[] } }
type Phase = 'checking' | 'starting' | 'paying' | 'unpaid' | 'unknown' | 'failed' | 'none'

/** Bank pages can be on any https host. The mock API is plain http. */
const mayLoad = (url: string) => /^https:\/\//i.test(url) || url.startsWith('about:') || (origin.startsWith('http://') && url.startsWith(`${origin}/`))

/** Paystack's own page inside the app. Only a completed order from the server counts as paid. */
export function Checkout({ api, ids, userId, go, back, paid }: {
  api: Client; ids: string[]; userId: string; go: Go; back: () => void; paid: (courseIds: string[]) => void
}) {
  const key = paymentKey(userId)
  const [phase, setPhase] = useState<Phase>('checking')
  const [url, setUrl] = useState('')
  const [message, setMessage] = useState('')
  const reference = useRef<string | null>(null)
  const lock = useRef(false)
  const mounted = useRef(true)
  const show = (next: Phase, text = '') => { if (mounted.current) { setPhase(next); setMessage(text) } }

  const finish = async ({ order }: Paid) => {
    if (order.status !== 'completed') throw Error('The payment is not confirmed yet.')
    reference.current = null
    await AsyncStorage.removeItem(key).catch(() => {})
    if (mounted.current) paid(order.items.map(item => item.courseId))
  }
  /** True when the server says this order is unpaid. Quiet checks run while the payment page is open, and change nothing unless it is paid. */
  const verify = async (quiet = false) => {
    if (lock.current || !reference.current) return
    lock.current = true
    if (!quiet) show('checking')
    try { await finish(await api<Paid>('checkout/verify', { reference: reference.current })) }
    catch (e) {
      const { status, message: text } = e as RequestError
      if (quiet) return
      // 400: Paystack has no successful charge for this order, which is what an abandoned page looks like.
      if (status === 400) show('unpaid')
      else if (status === 404 || status === 409) show('unpaid', `${text} Contact support if money left your account.`)
      else return show('unknown', text)
      return true
    } finally { lock.current = false }
  }
  const begin = async () => {
    if (lock.current) return
    lock.current = true
    show('starting')
    try {
      const result = await api<{ authorizationUrl: string; reference: string } | Paid>('checkout', { courseIds: ids, mobile: true })
      if ('order' in result) return await finish(result)
      if (!paymentPage(result.authorizationUrl) || !result.reference) throw Error('The payment link was not valid. You have not been charged.')
      await AsyncStorage.setItem(key, result.reference)
      reference.current = result.reference
      setUrl(result.authorizationUrl)
      show('paying')
    } catch (e) {
      const { status, message: text } = e as RequestError
      show('failed', status === 502 || status === 503 ? 'The payment service did not respond. You have not been charged.' : text)
    } finally { lock.current = false }
  }
  const forget = async () => {
    try { await AsyncStorage.removeItem(key); reference.current = null; return true }
    catch { setMessage('Could not clear the payment. Try again.'); return false }
  }

  const latest = useRef(verify)
  latest.current = verify
  const first = useRef(false)
  useEffect(() => {
    mounted.current = true
    if (!first.current) {
      first.current = true
      AsyncStorage.getItem(key).then(saved => {
        reference.current = saved
        if (saved) void verify()
        else if (ids.length) void begin()
        else show('none')
      }).catch(() => show('failed', 'Could not read your pending payment.'))
    }
    const state = AppState.addEventListener('change', next => { if (next === 'active') void latest.current(true) })
    const link = Linking.addEventListener('url', event => { if (checkoutReturn(event.url)) void latest.current() })
    return () => { mounted.current = false; state.remove(); link.remove() }
  }, [])
  useLeaveGuard(phase === 'paying' && {
    title: 'Leave the payment page?', leave: 'Leave', stay: 'Stay',
    message: 'If you have already paid, wait for this page to finish. You can also check the payment later from your cart.'
  })

  if (phase === 'paying') return <WebView source={{ uri: url }} style={{ flex: 1 }} originWhitelist={['*']} setSupportMultipleWindows={false}
    startInLoadingState renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} color={green} />}
    onShouldStartLoadWithRequest={({ url: next, isTopFrame }) => {
      // Android leaves isTopFrame out, and asks only about the page itself.
      if (isTopFrame === false) return true
      if (checkoutReturn(next)) { void verify(); return false }
      if (mayLoad(next)) return true
      void openExternal(next)
      return false
    }}
    // A form can bring the student back without the check above seeing it.
    onNavigationStateChange={({ url: next }) => { if (checkoutReturn(next)) void verify() }}
    onError={() => show('unknown', 'The payment page stopped loading.')} />

  if (phase === 'checking' || phase === 'starting') return <View style={[s.body, { alignItems: 'center' }]}>
    <ActivityIndicator color={green} /><Text accessibilityLiveRegion="polite" style={s.text}>{phase === 'starting' ? 'Opening the payment page…' : 'Checking your payment…'}</Text>
  </View>
  const titles = { unpaid: 'Payment not completed', unknown: 'Could not confirm the payment', failed: 'Payment did not start', none: 'No payment is waiting' }
  const help = {
    unpaid: 'You have not been enrolled. If money left your account, wait a few minutes and check again before you pay a second time.',
    unknown: 'If you have paid, do not pay again. Check once more in a moment.', failed: '', none: ''
  }
  return <View style={s.body}><View style={s.card}>
    <Text accessibilityRole="header" style={s.title}>{titles[phase]}</Text>
    {!!message && <Text style={s.error}>{message}</Text>}
    {!!help[phase] && <Text style={s.text}>{help[phase]}</Text>}
    {phase === 'unpaid' && !!ids.length && <Button label="Pay again" onPress={async () => {
      // A slow bank transfer may have arrived since the last check.
      if (await verify() && await forget()) await begin()
    }} />}
    {phase === 'failed' && !!ids.length && <Button label="Try again" onPress={begin} />}
    {(phase === 'unpaid' || phase === 'unknown') && <>
      <Button secondary={phase === 'unpaid'} label="Check payment again" onPress={() => verify()} />
      <Button secondary label="I cancelled this payment" onPress={async () => { if (await forget()) back() }} />
    </>}
    {(phase === 'failed' || phase === 'none') && <Button secondary label="Go to cart" onPress={() => go('Cart')} />}
  </View></View>
}
