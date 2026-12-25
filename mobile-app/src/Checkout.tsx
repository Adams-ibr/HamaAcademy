import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Linking, StyleSheet, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WebView } from 'react-native-webview'
import { checkoutReturn, Client, origin, type Payment, paymentAnswer, paymentRefusal } from './api'
import type { Go } from './navigation'
import { Button, green, openExternal, s, useLeaveGuard } from './ui'

/** The unconfirmed payment of one student. It outlives the app until the server or the student settles it. */
export const paymentKey = (userId: string) => `hama.payment.${userId}`

type Phase = 'checking' | 'starting' | 'paying' | 'pending' | 'unpaid' | 'failed' | 'unknown' | 'refused' | 'none'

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

  const keep = async (value: string) => {
    await AsyncStorage.setItem(key, value)
    reference.current = value
  }
  const forget = async () => {
    try { await AsyncStorage.removeItem(key); reference.current = null; return true }
    catch { if (mounted.current) setMessage('Could not clear the payment. Try again.'); return false }
  }
  const handle = async (answer: Payment) => {
    if (mounted.current) setUrl('url' in answer && answer.url || '')
    switch (answer.kind) {
      case 'paid':
        await forget()
        if (mounted.current) paid(answer.courseIds)
        return
      case 'pay':
        await keep(answer.reference)
        return show('paying')
      case 'pending':
        if (answer.reference) await keep(answer.reference)
        return show('pending', answer.message)
      case 'failed':
        await forget()
        return show('failed', answer.message)
      case 'unpaid': return show('unpaid')
      case 'unknown': return show(reference.current ? 'unknown' : 'refused', answer.message)
    }
  }
  const ask = async (path: string, body: object, quiet = false) => {
    if (lock.current) return
    lock.current = true
    if (!quiet) show(path === 'checkout' ? 'starting' : 'checking')
    try {
      const answer = await api(path, body).then(paymentAnswer, paymentRefusal)
      if (!quiet || answer.kind === 'paid') await handle(answer)
      return answer.kind
    } catch (e) { if (!quiet) show(reference.current ? 'unknown' : 'refused', (e as Error).message) }
    finally { lock.current = false }
  }
  /** Quiet checks run while the payment page is open, and change nothing unless it is paid. */
  const verify = async (quiet = false) => reference.current ? ask('checkout/verify', { reference: reference.current }, quiet) : undefined
  const begin = () => ask('checkout', { courseIds: ids, mobile: true })
  /** Asks about the old payment first: a slow bank transfer may have arrived. A new reference then replaces it. */
  const again = async () => {
    const answer = await verify()
    if (!answer || answer === 'unpaid' || answer === 'failed') await begin()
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
      }).catch(() => show('refused', 'Could not read your pending payment.'))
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
    onError={() => { setUrl(''); show('unknown', 'The payment page stopped loading.') }} />

  if (phase === 'checking' || phase === 'starting') return <View style={[s.body, { alignItems: 'center' }]}>
    <ActivityIndicator color={green} /><Text accessibilityLiveRegion="polite" style={s.text}>{phase === 'starting' ? 'Opening the payment page…' : 'Checking your payment…'}</Text>
  </View>
  const titles = { pending: 'Payment not confirmed yet', unpaid: 'Payment not completed', failed: 'Payment not completed',
    unknown: 'Could not check the payment', refused: 'Payment did not start', none: 'No payment is waiting' }
  const help = {
    pending: 'Do not pay again. Check once more in a few minutes.',
    unpaid: 'You have not been enrolled. If money left your account, wait a few minutes and check again before you pay a second time.',
    unknown: 'If you have paid, do not pay again. Check once more in a moment.', failed: '', refused: '', none: ''
  }
  const waiting = phase === 'pending' || phase === 'unpaid' || phase === 'unknown'
  return <View style={s.body}><View style={s.card}>
    <Text accessibilityRole="header" style={s.title}>{titles[phase]}</Text>
    {!!message && <Text style={phase === 'pending' ? s.text : s.error}>{message}</Text>}
    {!!help[phase] && <Text style={s.text}>{help[phase]}</Text>}
    {waiting && !!url && <Button label="Continue payment" onPress={() => show('paying')} />}
    {waiting && (!!reference.current || !!ids.length) && <Button secondary={!!url} label="Check again"
      // Without a reference only checkout can tell. The server resumes or refuses, and does not charge twice.
      onPress={() => reference.current ? verify() : begin()} />}
    {phase === 'unpaid' && !url && !!ids.length && <Button secondary label="Pay again" onPress={again} />}
    {(phase === 'failed' || phase === 'refused') && !!ids.length && <Button label="Try again" onPress={again} />}
    {(phase === 'unpaid' || phase === 'unknown') && <Button secondary label="I cancelled this payment" onPress={async () => { if (await forget()) back() }} />}
    {phase === 'pending' && <Button secondary label="My learning" onPress={() => go('Learning')} />}
    {(phase === 'failed' || phase === 'refused' || phase === 'none') && <Button secondary label="Go to cart" onPress={() => go('Cart')} />}
  </View></View>
}
