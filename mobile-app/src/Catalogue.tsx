import React, { useContext, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Client, Course, Enrollment, Lists, money, Outline, price } from './api'
import { minutes } from './media'
import type { Go } from './navigation'
import { paymentKey } from './Checkout'
import { CourseCover } from './Cover'
import { LessonFacts } from './Lesson'
import { Active, Button, Empty, Field, s, Status, useResource } from './ui'

type Navigation = { api: Client; go: Go }

export function Catalogue({ api, go, home }: Navigation & { home: boolean }) {
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])
  const catalogue = useResource<{ courses: Course[] }>(api, home ? 'courses?limit=4' : `courses?search=${encodeURIComponent(term)}`)
  return <>
    <Text accessibilityRole="header" style={s.title}>Explore courses</Text>
    {!home && <Field label="Search courses" placeholder="Python, design, Hausa…" returnKeyType="search" autoCorrect={false} value={query} onChangeText={setQuery} />}
    <Status resource={catalogue} />
    {catalogue.data?.courses.length === 0 && (term ?
      <Empty title="No matching courses" text={`Nothing matches “${term}”.`}><Button secondary label="Show all courses" onPress={() => setQuery('')} /></Empty> :
      <Empty title="No courses yet" text="New courses will appear here when they are published."><Button secondary label="Check again" onPress={() => catalogue.load()} /></Empty>)}
    {catalogue.data?.courses.map(course => <Pressable key={course.id} accessibilityRole="button"
      accessibilityLabel={`${course.title}, ${money(price(course))}`} onPress={() => go({ name: 'Course', id: course.id })}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.6 }]}>
      <CourseCover course={course} />
      <Text style={s.muted}>{[course.categoryName, course.level].filter(Boolean).join(' · ')}</Text>
      <Text style={s.title}>{course.title}</Text>
      <Text style={s.price}>{money(price(course))}</Text>
    </Pressable>)}
    {home && !!catalogue.data?.courses.length && <Button label="See all courses" onPress={() => go('Courses')} />}
  </>
}

function Points({ title, items }: { title: string; items?: string[] }) {
  if (!items?.length) return null
  return <View style={{ gap: 4 }}><Text style={s.title}>{title}</Text>
    {items.map((item, i) => <Text key={i} style={s.text}>•  {item}</Text>)}</View>
}

export function CourseDetail({ api, go, id, signedIn }: Navigation & { id: string; signedIn: boolean }) {
  const resource = useResource<{ course: Outline }>(api, `courses?slug=${encodeURIComponent(id)}`)
  const course = resource.data?.course
  if (!course) return <Status resource={resource} />
  const lessons = course.sections.flatMap(section => section.lessons)
  const facts = [course.level, minutes(lessons.reduce((sum, l) => sum + l.duration, 0)), `${lessons.length} lesson${lessons.length === 1 ? '' : 's'}`, course.instructorName]
  return <>
    <CourseCover course={course} />
    <Text accessibilityRole="header" style={s.hero}>{course.title}</Text>
    {!!course.subtitle && <Text style={s.text}>{course.subtitle}</Text>}
    <Text style={s.muted}>{facts.filter(Boolean).join(' · ')}</Text>
    <Text style={s.price}>{money(price(course))}{course.price > price(course) && <Text style={[s.muted, { textDecorationLine: 'line-through' }]}>  {money(course.price)}</Text>}</Text>
    {signedIn ? <Options api={api} course={course} go={go} /> : <Button label="Sign in to enroll" onPress={() => go('Sign in')} />}
    {!!course.description && <Text style={s.text}>{course.description}</Text>}
    <Points title="What you will learn" items={course.objectives} />
    <Points title="What you need" items={course.requirements} />
    <Text accessibilityRole="header" style={s.title}>Course content</Text>
    {!lessons.length && <Text style={s.text}>No lessons have been added yet.</Text>}
    {course.sections.map(section => <View key={section.id} style={s.card}>
      <Text style={s.title}>{section.title}</Text>
      {section.lessons.map(lesson => <LessonFacts key={lesson.id} lesson={lesson} />)}
    </View>)}
  </>
}

function Options({ api, course, go }: Navigation & { course: Course }) {
  const lists = useResource<Lists>(api, 'me/lists')
  const mine = useResource<{ enrollments: Enrollment[] }>(api, 'me/enrollments')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = lists.data?.wishlist.some(c => c.id === course.id)
  const inCart = lists.data?.cart.some(c => c.id === course.id)
  const learn = () => go({ name: 'Contents', id: course.id })
  const enroll = async () => {
    setBusy(true)
    setError('')
    try {
      await api('me/enrollments', { courseId: course.id })
      learn()
    } catch (e) {
      setError((e as Error).message)
      // The server answers the same way when the student already has the course.
      void mine.refresh()
    } finally { setBusy(false) }
  }
  if (mine.data?.enrollments.some(e => e.courseId === course.id)) return <Button label="Continue learning" onPress={learn} />
  return <>
    <Status resource={mine} />{!mine.busy && <Status resource={lists} />}
    {!!error && <Text style={s.error}>{error}</Text>}
    {mine.data && lists.data && <>
      {price(course) === 0 ? <Button label={busy ? 'Enrolling…' : 'Enroll free'} disabled={busy} onPress={enroll} /> :
        <Button label={inCart ? 'View cart' : 'Add to cart'} disabled={lists.busy} onPress={async () => {
          if (inCart || await lists.load({ list: 'cart', courseId: course.id, add: true })) go('Cart')
        }} />}
      <Button secondary label={saved ? 'Remove from wishlist' : 'Save to wishlist'} disabled={lists.busy}
        onPress={() => lists.load({ list: 'wishlist', courseId: course.id, add: !saved })} />
    </>}
  </>
}

/** A small cover and title that opens the course. */
export function CourseLine({ course, note, onPress }: { course: Partial<Course>; note?: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={[course.title, note].filter(Boolean).join(', ')} onPress={onPress}
    style={({ pressed }) => [s.row, { justifyContent: 'flex-start', gap: 12, opacity: pressed ? 0.6 : 1 }]}>
    <CourseCover compact course={course} />
    <View style={{ flex: 1 }}><Text style={s.title}>{course.title ?? 'Course'}</Text>{!!note && <Text style={s.text}>{note}</Text>}</View>
  </Pressable>
}

function usePendingPayment(userId: string) {
  const active = useContext(Active)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (active) AsyncStorage.getItem(paymentKey(userId)).then(reference => setPending(!!reference)).catch(() => {})
  }, [active, userId])
  return pending
}

export function PendingPayment({ userId, go, ids = [] }: { userId: string; go: Go; ids?: string[] }) {
  if (!usePendingPayment(userId)) return null
  return <Empty title="A payment is waiting" text="You left a payment before it was confirmed. Check it before you pay again.">
    <Button label="Check payment" onPress={() => go({ name: 'Checkout', ids })} /></Empty>
}

export function Saved({ api, go, cart, userId }: Navigation & { cart: boolean; userId: string }) {
  const lists = useResource<Lists>(api, 'me/lists')
  const list = cart ? 'cart' : 'wishlist'
  const rows = lists.data?.[list] ?? []
  const pending = usePendingPayment(userId)
  return <>
    <Text accessibilityRole="header" style={s.hero}>{cart ? 'Cart' : 'Wishlist'}</Text>
    {cart && <PendingPayment userId={userId} go={go} ids={rows.map(c => c.id)} />}
    <Status resource={lists} />
    {lists.data && !rows.length && <Empty title={`Your ${list} is empty`} text={cart ? 'Add a paid course to check out.' : 'Save a course to find it here later.'}>
      <Button secondary label="Find a course" onPress={() => go('Courses')} /></Empty>}
    {rows.map(c => <View key={c.id} style={s.card}>
      <CourseLine course={c} note={money(price(c))} onPress={() => go({ name: 'Course', id: c.id })} />
      {!cart && price(c) > 0 && <Button disabled={lists.busy} label="Add to cart" onPress={async () => {
        if (await lists.load({ list: 'cart', courseId: c.id, add: true })) go('Cart')
      }} />}
      <Button secondary disabled={lists.busy} label="Remove" onPress={() => lists.load({ list, courseId: c.id, add: false })} />
    </View>)}
    {cart && !pending && !!rows.length && <Button disabled={lists.busy} label={`Checkout · ${money(rows.reduce((sum, c) => sum + price(c), 0))}`}
      onPress={() => go({ name: 'Checkout', ids: rows.map(c => c.id) })} />}
  </>
}

export function Purchases({ api }: { api: Client }) {
  type Order = { id: string; status: string; total: number; createdAt: string; items: { title: string }[] }
  const orders = useResource<{ orders: Order[] }>(api, 'me/orders')
  return <>
    <Text accessibilityRole="header" style={s.hero}>My orders</Text><Status resource={orders} />
    {orders.data?.orders.length === 0 && <Empty title="No orders yet" text="Courses you pay for are listed here." />}
    {orders.data?.orders.map(o => <View key={o.id} style={s.card}>
      <Text style={s.title}>{o.items.map(i => i.title).join(', ')}</Text>
      <Text style={s.text}>{new Date(o.createdAt).toLocaleDateString()} · {money(o.total)} · {o.status}</Text>
    </View>)}
  </>
}
