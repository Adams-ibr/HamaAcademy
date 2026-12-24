import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import Ionicons from '@expo/vector-icons/Ionicons'
import { client, RequestError, type Session, type User } from './src/api'
import { Button, Field, green, s } from './src/ui'
import { Catalogue, Saved, Purchases } from './src/Catalogue'
import { Library, Certificates, Assessments } from './src/Study'
import { Assignments, Discussions, Messages } from './src/Community'
import { Teaching, Updates } from './src/Portal'

const tokenKey = 'hama.session'
const legacyKey = '@hama/mobile-token'
const tabs = ['Home', 'Courses', 'Learning', 'Profile'] as const
const icons = ['home-outline', 'grid-outline', 'play-circle-outline', 'person-outline'] as const
const tools = ['Updates', 'Assignments', 'Assessments', 'Calendar', 'Certificates', 'Messages', 'Community', 'Wishlist', 'Cart', 'Orders'] as const
type Screen = typeof tabs[number] | typeof tools[number] | 'Sign in' | 'Teaching'

export default function App() {
  return <SafeAreaProvider><SafeAreaView style={s.page}><Academy /></SafeAreaView></SafeAreaProvider>
}

function Academy() {
  const [session, setSession] = useState<Session>()
  const [ready, setReady] = useState(false)
  const [restoreError, setRestoreError] = useState('')
  const [history, setHistory] = useState<Screen[]>(['Home'])
  const [revision, refresh] = React.useReducer(n => n + 1, 0)
  const screen = history[history.length - 1]
  const go = (next: Screen) => setHistory(prev => [...prev, next])
  useEffect(() => {
    // Only navigate. Verification always uses the signed-in user's stored reference.
    const handle = (url: string | null) => {
      if (url === 'hamaacademy://checkout') {
        setHistory(prev => prev[prev.length - 1] === 'Cart' ? prev : [...prev, 'Cart'])
      }
    }
    void Linking.getInitialURL().then(handle).catch(() => {})
    const subscription = Linking.addEventListener('url', event => handle(event.url))
    return () => subscription.remove()
  }, [])
  const back = useCallback(() => {
    if (history.length <= 1) return false
    setHistory(prev => prev.slice(0, -1))
    return true
  }, [history])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', back)
    return () => sub.remove()
  }, [back])

  const forget = useCallback(async () => {
    setSession(undefined)
    setHistory(['Home'])
    try {
      await Promise.all([SecureStore.deleteItemAsync(tokenKey), AsyncStorage.removeItem(legacyKey)])
    } catch { setRestoreError('Unable to clear the stored session. Retry sign out.') }
  }, [])
  const active = React.useRef<string | undefined>(undefined)
  active.current = session?.token
  const api = useMemo(() => client(session?.token, () => {
    // Ignore an expired response from an account that has already signed out.
    if (session && active.current === session.token) void forget()
  }), [session, forget])

  const restore = useCallback(async () => {
    setReady(false)
    setRestoreError('')
    try {
      const token = await SecureStore.getItemAsync(tokenKey) || await AsyncStorage.getItem(legacyKey)
      if (!token) return
      await SecureStore.setItemAsync(tokenKey, token)
      await AsyncStorage.removeItem(legacyKey)
      const { user } = await client(token)<{ user: User }>('me')
      setSession({ token, user })
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) await forget()
      else setRestoreError('Unable to restore your account. Your sign-in has been kept.')
    } finally { setReady(true) }
  }, [forget])
  useEffect(() => { void restore() }, [restore])

  if (!ready) return <ActivityIndicator style={{ flex: 1 }} color={green} />
  if (restoreError) return <View style={s.body}><Text style={s.error}>{restoreError}</Text>
    <Button label="Retry" onPress={restore} />
    <Button secondary label="Sign out" onPress={() => { setRestoreError(''); void forget() }} /></View>

  const user = session?.user
  const render = () => {
    if (screen === 'Home' || screen === 'Courses') return <>
      {screen === 'Home' && <>
        <Text style={s.hero}>{user ? `Welcome, ${user.name.split(' ')[0]}` : 'Your learning, on the go.'}</Text>
        <Button label={user ? 'Continue learning' : 'Sign in or create account'} onPress={() => go(user ? 'Learning' : 'Sign in')} />
        {user && <View style={s.row}>{(['Assignments', 'Messages', 'Cart'] as const).map(label =>
          <Button key={label} secondary label={label} onPress={() => go(label)} />)}</View>}
      </>}
      <Catalogue api={api} signedIn={!!user} home={screen === 'Home'} go={go} />
    </>
    if (!session) return <Login success={async next => {
      await SecureStore.setItemAsync(tokenKey, next.token)
      setSession(next)
      if (screen === 'Sign in') back()
    }} />
    switch (screen) {
      case 'Updates': return <Updates api={api} />
      case 'Teaching': return <Teaching api={api} />
      case 'Learning': return <Library api={api} go={go} />
      case 'Cart': case 'Wishlist': return <Saved api={api} userId={session.user.id} cart={screen === 'Cart'} go={go} />
      case 'Certificates': return <Certificates api={api} />
      case 'Orders': return <Purchases api={api} />
      case 'Assignments': case 'Calendar': return <Assignments api={api} calendar={screen === 'Calendar'} />
      case 'Assessments': return <Assessments api={api} />
      case 'Community': return <Discussions api={api} />
      case 'Messages': return <Messages api={api} userId={session.user.id} />
      default: return <>
        <Text style={s.hero}>{session.user.name}</Text>
        <Text style={s.text}>{session.user.email} · {session.user.role}</Text>
        {['admin', 'instructor'].includes(session.user.role) && <Button label="Teaching dashboard" onPress={() => go('Teaching')} />}
        {tools.map(label => <Button key={label} label={label} secondary onPress={() => go(label)} />)}
        <Button label="Sign out" onPress={() => { void api('logout', {}).catch(() => {}); void forget() }} />
      </>
    }
  }
  return <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[s.row, { paddingHorizontal: 16, height: 56 }]}>
      {history.length > 1 && <Pressable accessibilityLabel="Back" hitSlop={10} onPress={back}><Ionicons name="arrow-back" size={24} color={green} /></Pressable>}
      <Image source={require('./assets/hama-logo.png')} resizeMode="contain" style={{ width: 134, height: 52 }} />
      <Pressable accessibilityLabel="Refresh" hitSlop={10} onPress={refresh}><Ionicons name="refresh" size={23} color={green} /></Pressable>
    </View>
    <ScrollView key={`${screen}-${revision}-${user?.id}`} keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
      {render()}
    </ScrollView>
    <View style={[s.row, { backgroundColor: 'white', paddingVertical: 10 }]}>
      {tabs.map((tab, i) => <Pressable key={tab} style={{ flex: 1, alignItems: 'center' }} onPress={() => {
        if (tab === screen) refresh()
        setHistory([tab])
      }}>
        <Ionicons name={icons[i]} size={23} color={screen === tab ? green : '#839087'} />
        <Text style={s.muted}>{tab}</Text>
      </Pressable>)}
    </View>
  </KeyboardAvoidingView>
}

function Login({ success }: { success: (session: Session) => Promise<void> }) {
  const [mode, setMode] = useState<'Sign in' | 'Register' | 'Reset password' | 'Resend confirmation'>('Sign in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const submit = async () => {
    setBusy(true)
    setNotice('')
    try {
      const api = client()
      const details = { email: email.trim(), password }
      if (mode === 'Sign in') await success(await api<Session>('login', details))
      else {
        if (mode === 'Register') await api('register', { ...details, name: name.trim(), role: 'student' })
        else if (mode === 'Resend confirmation') await api('resend-confirmation', details)
        else await api('forgot-password', { email: details.email })
        setNotice('Check your email for the link, then sign in.')
        setPassword('')
        setMode('Sign in')
      }
    } catch (error) { setNotice((error as Error).message) }
    finally { setBusy(false) }
  }
  return <View style={s.card}>
    <Text style={s.hero}>{mode}</Text>
    {mode === 'Register' && <Field placeholder="Full name" value={name} onChangeText={setName} />}
    <Field autoCapitalize="none" keyboardType="email-address" placeholder="Email" value={email} onChangeText={setEmail} />
    {mode !== 'Reset password' && <Field secureTextEntry placeholder="Password" value={password} onChangeText={setPassword} />}
    {!!notice && <Text style={s.text}>{notice}</Text>}
    <Button label={busy ? 'Please wait…' : mode} disabled={busy} onPress={submit} />
    {(['Sign in', 'Register', 'Reset password', 'Resend confirmation'] as const).filter(m => m !== mode).map(m =>
      <Button key={m} label={m} disabled={busy} secondary onPress={() => { setMode(m); setNotice('') }} />)}
  </View>
}
