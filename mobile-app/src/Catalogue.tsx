import React, { useEffect, useRef, useState } from 'react'
import { AppState, Image, Linking, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { checkoutHost, Client, Course, Enrollment, Lists, money, price } from './api'
import { Button, Field, s, Status, useResource } from './ui'

type Navigation = { api: Client; go: (page: 'Cart' | 'Learning' | 'Sign in' | 'Courses') => void }

export function Catalogue({ api, go, signedIn, home }: Navigation & { signedIn: boolean; home: boolean }) {
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])
  const catalogue = useResource<{ courses: Course[] }>(api, home ? 'courses?limit=4' : `courses?search=${encodeURIComponent(term)}`)
  const [selected, select] = useState<Course>()
  if (selected) return <>
    <Button secondary label="Back to catalogue" onPress={() => select(undefined)} />
    <Text style={s.hero}>{selected.title}</Text>
    <Text style={s.muted}>{selected.instructorName} · {selected.level} · {money(price(selected))}</Text>
    <Text style={s.text}>{selected.description}</Text>
    {signedIn ? <Options api={api} course={selected} go={go} /> : <Button label="Sign in to enroll" onPress={() => go('Sign in')} />}
  </>
  return <>
    <Text style={s.title}>Explore courses</Text>
    {!home && <Field placeholder="Search courses" value={query} onChangeText={setQuery} />}
    <Status resource={catalogue} />
    {catalogue.data?.courses.length === 0 && <Text style={s.text}>No matching courses.</Text>}
    {catalogue.data?.courses.map(course => <View key={course.id} style={s.card}>
      {!!course.thumbnail && <Image source={{ uri: course.thumbnail }} style={{ width: '100%', height: 145, borderRadius: 10 }} />}
      <Text style={s.muted}>{course.categoryName} · {course.level}</Text>
      <Text style={s.title}>{course.title}</Text>
      <Button secondary label={`View course · ${money(price(course))}`} onPress={() => select(course)} />
    </View>)}
    {home && <Button label="See all courses" onPress={() => go('Courses')} />}
  </>
}

function Options({ api, course, go }: Navigation & { course: Course }) {
  const lists = useResource<Lists>(api, 'me/lists')
  const mine = useResource<{ enrollments: Enrollment[] }>(api, 'me/enrollments')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = lists.data?.wishlist.some(c => c.id === course.id)
  const inCart = lists.data?.cart.some(c => c.id === course.id)
  const enroll = async () => {
    setBusy(true)
    try {
      await api('me/enrollments', { courseId: course.id })
      go('Learning')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  if (mine.data?.enrollments.some(e => e.courseId === course.id)) return <Button label="Continue learning" onPress={() => go('Learning')} />
  return <>
    <Status resource={mine} /><Status resource={lists} />
    {!!error && <Text style={s.error}>{error}</Text>}
    {mine.data && lists.data && <>
      {price(course) === 0 ? <Button label="Enroll free" disabled={busy} onPress={enroll} /> :
        <Button label={inCart ? 'View cart' : 'Add to cart'} disabled={lists.busy} onPress={async () => {
          if (inCart || await lists.load({ list: 'cart', courseId: course.id, add: true })) go('Cart')
        }} />}
      <Button secondary label={saved ? 'Remove from wishlist' : 'Save to wishlist'} disabled={lists.busy}
        onPress={() => lists.load({ list: 'wishlist', courseId: course.id, add: !saved })} />
    </>}
  </>
}

export function Saved({ api, go, cart, userId }: Navigation & { cart: boolean; userId: string }) {
  const lists = useResource<Lists>(api, 'me/lists')
  const list = cart ? 'cart' : 'wishlist'
  const rows = lists.data?.[list] ?? []
  return <>
    <Text style={s.hero}>{cart ? 'Cart' : 'Wishlist'}</Text>
    <Status resource={lists} />
    {lists.data && !rows.length && <Text style={s.text}>Your {list} is empty.</Text>}
    {rows.map(c => <View key={c.id} style={s.card}>
      <Text style={s.title}>{c.title} · {money(price(c))}</Text>
      {!cart && <Button disabled={lists.busy} label="Add to cart" onPress={async () => {
        if (await lists.load({ list: 'cart', courseId: c.id, add: true })) go('Cart')
      }} />}
      <Button secondary disabled={lists.busy} label="Remove" onPress={() => lists.load({ list, courseId: c.id, add: false })} />
    </View>)}
    {cart && <Checkout api={api} go={go} courses={rows} userId={userId} disabled={lists.busy} />}
  </>
}

function Checkout({ api, go, courses, userId, disabled }: Navigation & { courses: Course[]; userId: string; disabled: boolean }) {
  const key = `hama.payment.${userId}`
  const [pending, setPending] = useState<string>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const mounted = useRef(true)
  const pay = async (reference?: string) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      type Result = { authorizationUrl: string; reference: string } | { order: { status: string } }
      const result = reference ? await api<Result>('checkout/verify', { reference }) :
        await api<Result>('checkout', { courseIds: courses.map(c => c.id), mobile: true })
      if ('authorizationUrl' in result) {
        if (!checkoutHost(result.authorizationUrl) || !result.reference) throw Error('Invalid payment link.')
        await AsyncStorage.setItem(key, result.reference)
        setPending(result.reference)
        if (mounted.current) await Linking.openURL(result.authorizationUrl)
      } else {
        if (result.order.status !== 'completed') throw Error('Payment not confirmed yet.')
        await AsyncStorage.removeItem(key)
        if (mounted.current) go('Learning')
      }
    } catch (e) { setError((e as Error).message) }
    finally { lock.current = false; setBusy(false) }
  }
  useEffect(() => {
    mounted.current = true
    AsyncStorage.getItem(key).then(ref => {
      if (!mounted.current) return
      if (ref) { setPending(ref); void pay(ref) }
      else setBusy(false)
    }).catch(() => setError('Could not read pending payment. Refresh to retry.'))
    return () => { mounted.current = false }
  }, [key])
  useEffect(() => {
    if (!pending) return
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void pay(pending) })
    return () => sub.remove()
  }, [pending])
  return <>
    {!!error && <Text style={s.error}>{error}</Text>}
    {pending ? <>
      <Text style={s.text}>Return here after Paystack checkout to verify your payment.</Text>
      <Button disabled={busy} label="Verify payment" onPress={() => pay(pending)} />
      <Button disabled={busy} secondary label="I cancelled checkout" onPress={async () => {
        try { await AsyncStorage.removeItem(key); setPending(undefined); setError('') }
        catch { setError('Could not clear payment. Try again.') }
      }} />
    </> : !!courses.length && <Button disabled={busy || disabled}
      label={`Checkout · ${money(courses.reduce((sum,c) => sum + price(c), 0))}`} onPress={() => pay()} />}
  </>
}

export function Purchases({ api }: { api: Client }) {
  type Order = { id: string; status: string; total: number; createdAt: string; items: { title: string }[] }
  const orders = useResource<{ orders: Order[] }>(api, 'me/orders')
  return <>
    <Text style={s.hero}>My orders</Text><Status resource={orders} />
    {orders.data?.orders.length === 0 && <Text style={s.text}>No orders yet.</Text>}
    {orders.data?.orders.map(o => <View key={o.id} style={s.card}>
      <Text style={s.title}>{o.items.map(i => i.title).join(', ')}</Text>
      <Text style={s.text}>{new Date(o.createdAt).toLocaleDateString()} · {money(o.total)} · {o.status}</Text>
    </View>)}
  </>
}
