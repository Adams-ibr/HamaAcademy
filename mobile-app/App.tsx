import { usePlayRestore } from './src/playRestore'
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { ActivityIndicator, Alert, AppState, BackHandler, I18nManager, Image, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { StatusBar } from 'expo-status-bar'
import Ionicons from '@expo/vector-icons/Ionicons'
import { client, RequestError, type Session, type User } from './src/api'
import { keepProgress, sendProgress, unsentProgress } from './src/course'
import { known, language, languageKey, languages, pickLanguage, setLanguage, subscribeLanguage, t } from './src/i18n'
import { canGoBack, navigate, start, tabs, tools, top, type Go, type NavAction, type Route } from './src/navigation'
import { Active, Button, Empty, Field, Frame, type Guard, LeaveGuard, s } from './src/ui'
import { loadStoredTheme, useTheme } from './src/theme'
import { Catalogue, CourseDetail, PendingPayment, Saved, Purchases } from './src/Catalogue'
import { Checkout, paymentKey } from './src/Checkout'
import { Contents, LessonScreen } from './src/Lesson'
import { Login, PrivacyLink } from './src/Login'
import { Library, Certificates, Assessments, Attempt } from './src/Study'
import { Assignments, Chat, Discussions, Messages } from './src/Community'
import { Teaching, Updates } from './src/Portal'
import { ProgressStore } from './src/progress'
import { AnswerStore } from './src/quiz'

const tokenKey = 'hama.session'
const userKey = 'hama.user'
const legacyKey = '@hama/mobile-token'
const icons = ['home-outline', 'grid-outline', 'play-circle-outline', 'person-outline'] as const

export default function App() {
  const [ready, setReady] = useState(false)
  const { dark } = useTheme()
  useEffect(() => {
    // Not Intl: on Android it says English on a Hausa phone. Android puts the first language that the app declares in front,
    // so app.json declares the other Nigerian languages too. Otherwise [Yoruba, English] would arrive here as English.
    const device = I18nManager.getConstants().localeIdentifier ?? undefined
    Promise.all([AsyncStorage.getItem(languageKey).catch(() => null), loadStoredTheme()]).then(([saved]) => {
      setLanguage(pickLanguage(saved, device))
      setReady(true)
    })
  }, [])
  return <SafeAreaProvider><StatusBar style={dark ? 'light' : 'dark'} />{ready && <Academy />}</SafeAreaProvider>
}

function LanguageSwitch() {
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.label}>{t('account.language')}</Text>
    <View style={s.row}>{languages.map(({ code, name }) => <View key={code} style={{ flex: 1 }}>
      <Button label={name} selected={code === language()} secondary={code !== language()} onPress={() => {
        setLanguage(code)
        AsyncStorage.setItem(languageKey, code).catch(() => {})
      }} /></View>)}</View>
  </View>
}

function ThemeSwitch() {
  const { dark, toggle } = useTheme()
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.label}>{t('account.appearance')}</Text>
    <Button label={t(dark ? 'theme.switchToDay' : 'theme.switchToNight')} secondary onPress={toggle} />
  </View>
}

function Academy() {
  // Everything below is drawn again when the language changes.
  useSyncExternalStore(subscribeLanguage, language)
  const { palette, dark } = useTheme()
  const [session, setSession] = useState<Session>()
  const [ready, setReady] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<'account.restoreFailed' | 'account.signOutFailed'>()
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
  const adopt = useCallback(async (next: Session) => {
    active.current = next.token
    const { id, name, email, role } = next.user
    await Promise.all([
      SecureStore.setItemAsync(tokenKey, next.token),
      SecureStore.setItemAsync(userKey, JSON.stringify({ id, name, email, role }))
    ]).catch(() => {})
    if (active.current !== next.token) return
    setSession(next)
    setRestoreError(undefined)
  }, [])
  /** After an expired sign-in the screens stay where they are, and ask for a new one. */
  const forget = useCallback(async (expired = false) => {
    active.current = undefined
    guard.current = null
    setSession(undefined)
    setRestoreError(undefined)
    dispatch(expired ? { type: 'expired', notice: t('account.expired') } : { type: 'reset', tab: 'Home' })
    try {
      await Promise.all([SecureStore.deleteItemAsync(tokenKey), SecureStore.deleteItemAsync(userKey), AsyncStorage.removeItem(legacyKey)])
    } catch { setRestoreError('account.signOutFailed') }
  }, [])
  const token = session?.token
  const userId = session?.user.id
  const { api, progress, answers } = useMemo(() => {
    const api = client(token, () => {
      // Ignore an expired response from an account that has already signed out.
      if (token && active.current === token) void forget(true)
    })
    const progress = userId ? new ProgressStore(AsyncStorage, userId) : undefined
    if (progress) keepProgress(api, progress)
    return { api, progress, answers: userId ? new AnswerStore(AsyncStorage, userId) : undefined }
  }, [token, userId, forget])
  /** An expired sign-in keeps unsent lessons and answers for the next one. Signing out does not. */
  usePlayRestore(api, userId)
  const [leaving, setLeaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const purgeUserStorage = async (id: string) => {
    const keys = new Set([`hama.progress.${id}`, `hama.answers.${id}`, paymentKey(id)])
    try {
      for (const key of await AsyncStorage.getAllKeys()) {
        if (key.startsWith('hama.') && key.endsWith(`.${id}`)) keys.add(key)
      }
    } catch { /* Locked or unavailable storage is cleared below as far as possible. */ }
    await Promise.all([...keys].map(key => AsyncStorage.removeItem(key).catch(() => {})))
  }
  const signOut = async () => {
    setLeaving(true)
    const unsent = await unsentProgress(api).finally(() => setLeaving(false))
    const finish = async () => {
      // The sign-in may have expired meanwhile.
      if (!token || active.current !== token) return
      await Promise.all([
        progress?.clear().catch(() => {}),
        answers?.clear().catch(() => {}),
        userId ? AsyncStorage.removeItem(paymentKey(userId)).catch(() => {}) : Promise.resolve()
      ])
      if (active.current !== token) return
      void api('logout', {}).catch(() => {})
      await forget()
    }
    if (!unsent) return finish()
    if (active.current === token) Alert.alert(t('account.unsentTitle'), t('account.unsentText'), [
      { text: t('account.stay'), style: 'cancel' },
      { text: t('common.signOut'), style: 'destructive', onPress: () => { void finish() } }
    ])
  }
  const deleteAccount = async (password: string) => {
    setDeleting(true)
    setDeleteError('')
    try {
      await api('account', { password }, 'DELETE')
      if (userId) await purgeUserStorage(userId)
      await Promise.all([progress?.clear().catch(() => {}), answers?.clear().catch(() => {})])
      setDeleteOpen(false)
      setPassword('')
      await forget()
    } catch (e) {
      setDeleteError((e as Error).message)
    } finally {
      setDeleting(false)
    }
  }
  useEffect(() => {
    if (!progress) return
    // Nothing tells the app that it is online again, so what is waiting is tried once a minute.
    const send = () => void sendProgress(api)
    send()
    const timer = setInterval(send, 60000)
    const state = AppState.addEventListener('change', next => { if (next === 'active') send() })
    return () => { clearInterval(timer); state.remove() }
  }, [api, progress])

  /** The saved user is shown at once, so the app also opens offline. The server then has the last word. */
  const restore = useCallback(async () => {
    setRestoreError(undefined)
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
      if (active.current === saved) await adopt({ token: saved, user })
    } catch (error) {
      if (saved && active.current !== saved) return
      if (error instanceof RequestError && error.status === 401) await forget(true)
      else if (!known) setRestoreError('account.restoreFailed')
    } finally { setReady(true); setRestoring(false) }
  }, [forget, adopt])
  useEffect(() => { void restore() }, [restore])

  if (!ready) return <ActivityIndicator style={{ flex: 1 }} color={palette.green} />

  const user = session?.user
  const account = !session && (restoreError ? <View style={s.card}><Text style={s.error}>{t(restoreError)}</Text>
    <Button label={t('common.retry')} onPress={restore} />
    <Button secondary label={t('common.signOut')} onPress={() => forget()} /></View> :
    restoring && <Empty title={t('account.restoring')}><ActivityIndicator color={palette.green} /></Empty>)

  const render = (to: Route, revision: number) => {
    const force = revision > 0
    if (to.name === 'Home' || to.name === 'Courses') return <>
      {account}
      {to.name === 'Home' && <>
        <Text accessibilityRole="header" style={s.hero}>{user ? t('home.welcome', { name: user.name.split(' ')[0] }) : t('home.guest')}</Text>
        {(user || !account) && <Button label={t(user ? 'common.continueLearning' : 'home.signIn')} onPress={() => go(user ? 'Learning' : 'Sign in')} />}
        {user && <PendingPayment userId={user.id} go={go} />}
        {user && <View style={[s.row, { flexWrap: 'wrap' }]}>{(['Assignments', 'Messages', 'Cart'] as const).map(label =>
          <Button key={label} secondary label={t(`page.${label}`)} onPress={() => go(label)} />)}</View>}
      </>}
      <Catalogue api={api} home={to.name === 'Home'} go={go} category={to.name === 'Courses' && 'category' in to ? to.category : undefined} />
    </>
    if (to.name === 'Course') return <CourseDetail api={api} id={to.id} signedIn={!!user} go={go} />
    if (!session) return account || <><Login success={async next => {
      await adopt(next)
      dispatch({ type: 'signedIn' })
    }} /><LanguageSwitch /><ThemeSwitch /></>
    switch (to.name) {
      case 'Contents': return <Contents api={api} go={go} id={to.id} force={force} />
      case 'Lesson': return <LessonScreen api={api} go={go} id={to.id} lesson={to.lesson} force={force} />
      case 'Quiz': return <Attempt api={api} id={to.id} exit={back} store={answers} />
      case 'Checkout': return <Checkout api={api} ids={to.ids} userId={session.user.id} go={go} back={back} paid={ids => dispatch({
        type: 'reset', tab: 'Learning', routes: ids.length === 1 ? [{ name: 'Contents', id: ids[0] }] : [],
        notice: t('pay.confirmed')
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
      case 'Messages': return <Messages api={api} go={go} />
      case 'Chat': return <Chat api={api} id={to.id} userId={session.user.id} />
      default: return <>
        <Text accessibilityRole="header" style={s.hero}>{session.user.name}</Text>
        <Text style={s.text}>{session.user.email} · {known('role', session.user.role)}</Text>
        <LanguageSwitch />
        <ThemeSwitch />
        {['admin', 'instructor'].includes(session.user.role) && <Button label={t('account.teaching')} onPress={() => go('Teaching')} />}
        {tools.map(label => <Button key={label} label={t(`page.${label}`)} secondary onPress={() => go(label)} />)}
        <Button label={t(deleting ? 'common.wait' : 'account.delete')} secondary disabled={deleting}
          onPress={() => { setPassword(''); setDeleteError(''); setDeleteOpen(true) }} />
        <Button label={t(leaving ? 'common.wait' : 'common.signOut')} disabled={leaving} onPress={signOut} />
        <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={() => { if (!deleting) setDeleteOpen(false) }}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 18 }}>
            <View style={s.card}>
              <PrivacyLink />
              <Text accessibilityRole="header" style={s.title}>{t('account.deleteTitle')}</Text>
              <Text style={s.text}>{t('account.deleteText')}</Text>
              <Field label={t('account.deletePasswordLabel')} hint={t('account.deletePasswordHint')} error={deleteError}
                password value={password} onChangeText={setPassword} autoCapitalize="none" autoCorrect={false}
                textContentType="password" />
              <Button label={t(deleting ? 'common.wait' : 'account.delete')} disabled={deleting || !password}
                onPress={() => { void deleteAccount(password) }} />
              <Button secondary label={t('account.deleteCancel')} disabled={deleting}
                onPress={() => { setDeleteOpen(false); setPassword(''); setDeleteError('') }} />
            </View>
          </View>
        </Modal>
      </>
    }
  }
  // These scroll inside themselves and need the whole height.
  const tall = (name: string) => !!session && ['Lesson', 'Checkout', 'Quiz', 'Chat'].includes(name)
  const root = nav.stack[0].route.name
  return <LeaveGuard.Provider value={guard}><Frame>{keyboard => <>
    <View style={[s.row, { paddingHorizontal: 6, height: 56 }]}>
      {nav.stack.length > 1 ? <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} style={s.icon} onPress={back}><Ionicons name="arrow-back" size={24} color={palette.green} /></Pressable> : <View style={s.icon} />}
      <Image source={dark ? require('./assets/hama-logo-on-dark.png') : require('./assets/hama-logo.png')} accessibilityLabel="Hama Academy" resizeMode="contain" style={{ width: 134, height: 52 }} />
      {route.name === 'Checkout' ? <View style={s.icon} /> :
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.refresh')} style={s.icon} onPress={refresh}><Ionicons name="refresh" size={23} color={palette.green} /></Pressable>}
    </View>
    {!!nav.notice && <View accessibilityLiveRegion="polite" style={s.notice}><Text style={[s.text, { flex: 1 }]}>{nav.notice}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} style={s.icon} onPress={() => dispatch({ type: 'dismiss' })}><Ionicons name="close" size={22} color={palette.green} /></Pressable></View>}
    {/* Screens underneath are kept, so Back returns to the same search and scroll position. */}
    {nav.stack.map(({ key, route: to }, i) => {
      const revision = revisions[key] ?? 0
      const shown = i === nav.stack.length - 1
      const screen = render(to, revision)
      return <View key={`${key}-${revision}`} style={shown ? { flex: 1 } : { display: 'none' }}><Active.Provider value={shown}>
        {tall(to.name) ? screen : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>{screen}</ScrollView>}
      </Active.Provider></View>
    })}
    {!keyboard && !tall(route.name) && <View accessibilityRole="tablist" style={[s.row, { backgroundColor: palette.tabBar, gap: 0, alignItems: 'stretch' }]}>
      {tabs.map((tab, i) => <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={t(`page.${tab}`)} accessibilityState={{ selected: root === tab }}
        style={{ flex: 1, minHeight: 56, paddingVertical: 6, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' }} onPress={() => {
          if (tab === route.name) refresh()
          else move({ type: 'reset', tab })
        }}>
        <Ionicons name={icons[i]} size={23} color={root === tab ? palette.green : palette.tabInactive} />
        <Text style={[s.muted, { fontSize: 12, lineHeight: 16, textAlign: 'center', alignSelf: 'stretch' }]}>{t(`page.${tab}`)}</Text>
      </Pressable>)}
    </View>}
  </>}</Frame></LeaveGuard.Provider>
}
