import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Image, Linking, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { StatusBar } from 'expo-status-bar'
import Ionicons from '@expo/vector-icons/Ionicons'
import { client, RequestError, type Session, type User } from './src/api'
import { canGoBack, navigate, start, tabs, tools, top, type Go, type NavAction, type Route } from './src/navigation'
import { Active, Button, Empty, Frame, green, type Guard, LeaveGuard, s } from './src/ui'
import { Catalogue, CourseDetail, PendingPayment, Saved, Purchases } from './src/Catalogue'
import { Checkout } from './src/Checkout'
import { Contents, LessonScreen } from './src/Lesson'
import { Login } from './src/Login'
import { Library, Certificates, Assessments, Attempt } from './src/Study'
import { Assignments, Discussions, Messages } from './src/Community'
import { Teaching, Updates } from './src/Portal'

const tokenKey = 'hama.session'
const userKey = 'hama.user'
const legacyKey = '@hama/mobile-token'
const icons = ['home-outline', 'grid-outline', 'play-circle-outline', 'person-outline'] as const

export default function App() {
  return <SafeAreaProvider><StatusBar style="dark" /><Academy /></SafeAreaProvider>
}

function Academy() {
  const [session, setSession] = useState<Session>()
  const [ready, setReady] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState('')
  const [nav, dispatch] = useReducer(navigate, start)
  const [revisions, setRevisions] = useState<Record<number, number>>({})
  const guard = useRef<Guard | null>(null)
  const route = top(nav)
  const latest = useRef(nav)
  latest.current = nav

  /** Asks first when the current screen holds something that would be lost. */
  const leave = useCallback((action: () => void) => {
    const { current } = guard
    if (!current) return action()
    Alert.alert(current.title, current.message, [
      { text: current.stay, style: 'cancel' },
      { text: current.leave, style: 'destructive', onPress: action }
    ])
  }, [])
  const move = useCallback((action: NavAction) => leave(() => dispatch(action)), [leave])
  const go = useCallback<Go>(to => move({ type: 'go', to }), [move])
  const back = useCallback(() => move({ type: 'back' }), [move])
  const refresh = () => {
    const { key } = nav.stack[nav.stack.length - 1]
    leave(() => setRevisions(prev => ({ ...prev, [key]: (prev[key] ?? 0) + 1 })))
  }
  useEffect(() => {
    // Only navigate. Verification always uses the signed-in user's stored reference.
    const handle = (url: string | null) => {
      if (url !== 'hamaacademy://checkout') return
      const open = latest.current.stack.find(entry => entry.route.name === 'Checkout')
      if (top(latest.current).name !== 'Checkout') go(open?.route ?? { name: 'Checkout', ids: [] })
    }
    void Linking.getInitialURL().then(handle).catch(() => {})
    const link = Linking.addEventListener('url', event => handle(event.url))
    const hardware = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack(latest.current)) return false
      back()
      return true
    })
    return () => { link.remove(); hardware.remove() }
  }, [go, back])

  // The sign-in now in use. An answer for an older one is ignored.
  const active = useRef<string | undefined>(undefined)
  const adopt = useCallback((next: Session) => {
    active.current = next.token
    setSession(next)
    setRestoreError('')
    const { id, name, email, role } = next.user
    SecureStore.setItemAsync(userKey, JSON.stringify({ id, name, email, role })).catch(() => {})
  }, [])
  const forget = useCallback(async () => {
    active.current = undefined
    guard.current = null
    setSession(undefined)
    setRestoreError('')
    dispatch({ type: 'reset', tab: 'Home' })
    try {
      await Promise.all([SecureStore.deleteItemAsync(tokenKey), SecureStore.deleteItemAsync(userKey), AsyncStorage.removeItem(legacyKey)])
    } catch { setRestoreError('Unable to clear the stored session. Retry sign out.') }
  }, [])
  const token = session?.token
  const api = useMemo(() => client(token, () => {
    // Ignore an expired response from an account that has already signed out.
    if (token && active.current === token) void forget()
  }), [token, forget])

  /** The saved user is shown at once, so the app also opens offline. The server then has the last word. */
  const restore = useCallback(async () => {
    setRestoreError('')
    setRestoring(true)
    let saved: string | null = null
    let known = false
    try {
      saved = await SecureStore.getItemAsync(tokenKey) || await AsyncStorage.getItem(legacyKey)
      if (!saved) return
      active.current = saved
      await SecureStore.setItemAsync(tokenKey, saved)
      await AsyncStorage.removeItem(legacyKey)
      const cached = await SecureStore.getItemAsync(userKey).catch(() => null)
      if (cached) { setSession({ token: saved, user: JSON.parse(cached) as User }); known = true }
      setReady(true)
      const { user } = await client(saved)<{ user: User }>('me')
      if (active.current === saved) adopt({ token: saved, user })
    } catch (error) {
      if (saved && active.current !== saved) return
      if (error instanceof RequestError && error.status === 401) await forget()
      else if (!known) setRestoreError('Unable to restore your account. Your sign-in has been kept.')
    } finally { setReady(true); setRestoring(false) }
  }, [forget, adopt])
  useEffect(() => { void restore() }, [restore])

  if (!ready) return <ActivityIndicator style={{ flex: 1 }} color={green} />

  const user = session?.user
  const account = !session && (restoreError ? <View style={s.card}><Text style={s.error}>{restoreError}</Text>
    <Button label="Retry" onPress={restore} />
    <Button secondary label="Sign out" onPress={forget} /></View> :
    restoring && <Empty title="Restoring your account…"><ActivityIndicator color={green} /></Empty>)

  const render = (to: Route, revision: number) => {
    const force = revision > 0
    if (to.name === 'Home' || to.name === 'Courses') return <>
      {account}
      {to.name === 'Home' && <>
        <Text accessibilityRole="header" style={s.hero}>{user ? `Welcome, ${user.name.split(' ')[0]}` : 'Your learning, on the go.'}</Text>
        {(user || !account) && <Button label={user ? 'Continue learning' : 'Sign in or create account'} onPress={() => go(user ? 'Learning' : 'Sign in')} />}
        {user && <PendingPayment userId={user.id} go={go} />}
        {user && <View style={s.row}>{(['Assignments', 'Messages', 'Cart'] as const).map(label =>
          <Button key={label} secondary label={label} onPress={() => go(label)} />)}</View>}
      </>}
      <Catalogue api={api} home={to.name === 'Home'} go={go} />
    </>
    if (to.name === 'Course') return <CourseDetail api={api} id={to.id} signedIn={!!user} go={go} />
    if (!session) return account || <Login success={async next => {
      await SecureStore.setItemAsync(tokenKey, next.token)
      adopt(next)
      dispatch({ type: 'signedIn' })
    }} />
    switch (to.name) {
      case 'Contents': return <Contents api={api} go={go} id={to.id} force={force} />
      case 'Lesson': return <LessonScreen api={api} go={go} id={to.id} lesson={to.lesson} force={force} />
      case 'Quiz': return <Attempt api={api} id={to.id} exit={back} />
      case 'Checkout': return <Checkout api={api} ids={to.ids} userId={session.user.id} go={go} back={back} paid={ids => dispatch({
        type: 'reset', tab: 'Learning', routes: ids.length === 1 ? [{ name: 'Contents', id: ids[0] }] : [],
        notice: 'Payment confirmed. You are enrolled.'
      })} />
      case 'Updates': return <Updates api={api} />
      case 'Teaching': return <Teaching api={api} />
      case 'Learning': return <Library api={api} go={go} />
      case 'Cart': case 'Wishlist': return <Saved api={api} userId={session.user.id} cart={to.name === 'Cart'} go={go} />
      case 'Certificates': return <Certificates api={api} student={session.user.name} />
      case 'Orders': return <Purchases api={api} />
      case 'Assignments': case 'Calendar': return <Assignments api={api} calendar={to.name === 'Calendar'} />
      case 'Assessments': return <Assessments api={api} go={go} />
      case 'Community': return <Discussions api={api} />
      case 'Messages': return <Messages api={api} userId={session.user.id} />
      default: return <>
        <Text accessibilityRole="header" style={s.hero}>{session.user.name}</Text>
        <Text style={s.text}>{session.user.email} · {session.user.role}</Text>
        {['admin', 'instructor'].includes(session.user.role) && <Button label="Teaching dashboard" onPress={() => go('Teaching')} />}
        {tools.map(label => <Button key={label} label={label} secondary onPress={() => go(label)} />)}
        <Button label="Sign out" onPress={() => { void api('logout', {}).catch(() => {}); void forget() }} />
      </>
    }
  }
  // These scroll inside themselves and need the whole height.
  const tall = (name: string) => !!session && (name === 'Lesson' || name === 'Checkout')
  const root = nav.stack[0].route.name
  return <LeaveGuard.Provider value={guard}><Frame>{keyboard => <>
    <View style={[s.row, { paddingHorizontal: 6, height: 56 }]}>
      {nav.stack.length > 1 ? <Pressable accessibilityRole="button" accessibilityLabel="Back" style={s.icon} onPress={back}><Ionicons name="arrow-back" size={24} color={green} /></Pressable> : <View style={s.icon} />}
      <Image source={require('./assets/hama-logo.png')} accessibilityLabel="Hama Academy" resizeMode="contain" style={{ width: 134, height: 52 }} />
      {route.name === 'Checkout' ? <View style={s.icon} /> :
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh" style={s.icon} onPress={refresh}><Ionicons name="refresh" size={23} color={green} /></Pressable>}
    </View>
    {!!nav.notice && <View accessibilityLiveRegion="polite" style={s.notice}><Text style={[s.text, { flex: 1 }]}>{nav.notice}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" style={s.icon} onPress={() => dispatch({ type: 'dismiss' })}><Ionicons name="close" size={22} color={green} /></Pressable></View>}
    {/* Screens underneath are kept, so Back returns to the same search and scroll position. */}
    {nav.stack.map(({ key, route: to }, i) => {
      const revision = revisions[key] ?? 0
      const shown = i === nav.stack.length - 1
      const screen = render(to, revision)
      return <View key={`${key}-${revision}`} style={shown ? { flex: 1 } : { display: 'none' }}><Active.Provider value={shown}>
        {tall(to.name) ? screen : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>{screen}</ScrollView>}
      </Active.Provider></View>
    })}
    {!keyboard && !tall(route.name) && <View accessibilityRole="tablist" style={[s.row, { backgroundColor: 'white' }]}>
      {tabs.map((tab, i) => <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={tab} accessibilityState={{ selected: root === tab }}
        style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' }} onPress={() => {
          if (tab === route.name) refresh()
          else move({ type: 'reset', tab })
        }}>
        <Ionicons name={icons[i]} size={23} color={root === tab ? green : '#607168'} />
        <Text style={s.muted}>{tab}</Text>
      </Pressable>)}
    </View>}
  </>}</Frame></LeaveGuard.Provider>
}
