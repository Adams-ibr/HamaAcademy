import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, AppState, Linking, StyleSheet, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WebView } from 'react-native-webview'
import { checkoutReturn, client, type Client, origin, type Payment, paymentChecks, supportAddress, supportFallback, supportLink } from './api'
import { t } from './i18n'
import { isSafeRedirect } from './media'
import type { Go } from './navigation'
import { Button, openExternal, openSafeLink, s, useLeaveGuard } from './ui'
import { useTheme } from './theme'

/** The unconfirmed payment of one student. It outlives the app until the server or the student settles it. */
export const paymentKey = (userId: string) => `hama.payment.${userId}`

type Phase = 'checking' | 'starting' | 'paying' | 'pending' | 'unpaid' | 'unsure' | 'mismatch' | 'failed' | 'unknown' | 'refused' | 'none'

/** Bank pages can be on any https host. The mock API is plain http. */
const mayLoad = (url: string) => /^https:\/\//i.test(url) || url.startsWith('about:') || (origin.startsWith('http://') && url.startsWith(`${origin}/`))

/** Paystack's own page inside the app. Only a completed order from the server counts as paid. */
export function Checkout({ api, ids, userId, go, back, paid }: {
  api: Client; ids: string[]; userId: string; go: Go; back: () => void; paid: (courseIds: string[]) => void
}) {
  const { palette } = useTheme()
  const key = paymentKey(userId)
  const [phase, setPhase] = useState<Phase>('checking')
  const [url, setUrl] = useState('')
  const [message, setMessage] = useState('')
  const reference = useRef<string | null>(null)
  const mounted = useRef(true)
  const [address, setAddress] = useState(supportFallback)
  const show = (next: Phase, text = '') => { if (mounted.current) { setPhase(next); setMessage(text) } }

  const keep = async (value: string) => {
    await AsyncStorage.setItem(key, value)
    reference.current = value
  }
  const forget = async () => {
    try { await AsyncStorage.removeItem(key); reference.current = null; return true }
    catch { if (mounted.current) setMessage(t('pay.clearFailed')); return false }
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
      case 'unsure': return show(reference.current ? 'unsure' : 'refused', reference.current ? '' : answer.message)
      case 'mismatch': return show('mismatch')
      case 'unknown': return show(reference.current ? 'unknown' : 'refused', answer.message)
    }
  }
  const answered = useRef(handle)
  answered.current = handle
  const [ask] = useState(() => paymentChecks({
    api, asking: path => show(path === 'checkout' ? 'starting' : 'checking'), answered: answer => answered.current(answer),
    failed: text => show(reference.current ? 'unknown' : 'refused', text)
  }))
  /** Quiet checks run while the payment page is open, and change nothing unless it is paid. */
  const verify = async (quiet = false) => reference.current ? ask('checkout/verify', () => ({ reference: reference.current }), quiet) : undefined
  const begin = () => ask('checkout', () => ({ courseIds: ids, mobile: true }))
  /** Asks about the old payment first: a slow bank transfer may have arrived. A new reference then replaces it. */
  const again = async () => {
    const answer = await verify()
    if (!reference.current || answer === 'unpaid') await begin()
  }
  const startOver = (title: string, warning: string, action: string) => Alert.alert(title, warning, [
    { text: t('pay.keep'), style: 'cancel' },
    { text: action, style: 'destructive', onPress: async () => { if (await forget()) { if (ids.length) await begin(); else back() } } }
  ])

  const latest = useRef(verify)
  latest.current = verify
  const paying = useRef(false)
  paying.current = phase === 'paying'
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
      }).catch(() => show('refused', t('pay.readFailed')))
    }
    const state = AppState.addEventListener('change', next => { if (next === 'active') void latest.current(true) })
    const link = Linking.addEventListener('url', event => {
      // Any page or app can send this link, so it must not close a page where card details are being typed.
      if (checkoutReturn(event.url)) void latest.current(paying.current)
    })
    return () => { mounted.current = false; state.remove(); link.remove() }
  }, [])
  useEffect(() => { client()('settings').then(data => { if (mounted.current) setAddress(supportAddress(data)) }, () => {}) }, [])
  useLeaveGuard(phase === 'paying' && {
    title: t('pay.leaveTitle'), message: t('pay.leaveText'), leave: t('common.leave'), stay: t('pay.stay')
  })

  if (phase === 'paying') return <WebView source={{ uri: url }} style={{ flex: 1 }} originWhitelist={['*']} setSupportMultipleWindows={false}
    startInLoadingState renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} color={palette.green} />}
    onShouldStartLoadWithRequest={({ url: next, isTopFrame }) => {
      // Android leaves isTopFrame out, and asks only about the page itself.
      if (isTopFrame === false) return true
      if (checkoutReturn(next)) { void verify(); return false }
      if (mayLoad(next)) return true
      void openSafeLink(next)
      return false
    }}
    // A form can bring the student back without the check above seeing it.
    onNavigationStateChange={({ url: next }) => {
      if (checkoutReturn(next)) void verify()
      else if (!mayLoad(next) && !isSafeRedirect(next)) { setUrl(''); show('unknown', t('common.cannotOpen')) }
    }}
    onError={() => { setUrl(''); show('unknown', t('pay.pageFailed')) }} />

  if (phase === 'checking' || phase === 'starting') return <View style={[s.body, { alignItems: 'center' }]}>
    <ActivityIndicator color={palette.green} /><Text accessibilityLiveRegion="polite" style={s.text}>{t(`pay.${phase}`)}</Text>
  </View>
  const waiting = phase === 'pending' || phase === 'unpaid' || phase === 'unsure' || phase === 'mismatch' || phase === 'unknown'
  return <View style={s.body}><View style={s.card}>
    <Text accessibilityRole="header" style={s.title}>{t(`pay.title.${phase}`)}</Text>
    {!!message && <Text style={phase === 'pending' ? s.text : s.error}>{message}</Text>}
    {waiting && <Text style={s.text}>{t(`pay.help.${phase}`)}</Text>}
    {waiting && !!url && <Button label={t('pay.continue')} onPress={() => show('paying')} />}
    {waiting && (!!reference.current || !!ids.length) && <Button secondary={!!url} label={t('pay.checkAgain')}
      // Without a reference only checkout can tell. The server resumes or refuses, and does not charge twice.
      onPress={() => reference.current ? verify() : begin()} />}
    {phase === 'unpaid' && !url && !!ids.length && <Button secondary label={t('pay.again')} onPress={again} />}
    {(phase === 'unsure' || phase === 'mismatch') && <>
      <Button secondary label={t('pay.support')} onPress={() => openExternal(supportLink(address, reference.current))} />
      <Text selectable style={s.muted}>{address}</Text></>}
    {phase === 'unsure' && <Button secondary label={t('pay.didNotPay')} onPress={() =>
      startOver(t('pay.restartTitle'), t('pay.restartText'), t('pay.restartAction'))} />}
    {phase === 'mismatch' && <Button secondary label={t('pay.clearAndRestart')} onPress={() =>
      startOver(t('pay.clearTitle'), t('pay.clearText'), t('pay.clearAction'))} />}
    {(phase === 'failed' || phase === 'refused') && !!ids.length && <Button label={t('common.retry')} onPress={again} />}
    {(phase === 'unpaid' || phase === 'unknown') && <Button secondary label={t('pay.cancelled')} onPress={async () => { if (await forget()) back() }} />}
    {phase === 'pending' && <Button secondary label={t('pay.myLearning')} onPress={() => go('Learning')} />}
    {(phase === 'failed' || phase === 'refused' || phase === 'none') && <Button secondary label={t('pay.goToCart')} onPress={() => go('Cart')} />}
  </View></View>
}
