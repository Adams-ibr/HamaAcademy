import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useVideoPlayer, VideoView } from 'expo-video'
import { WebView } from 'react-native-webview'
import { Client, Course, CoursePage, Enrollment, joinPages, Lists, money, Outline, pagedCatalogue, price } from './api'
import { date, known, language, t } from './i18n'
import { minutes, parseVideo } from './media'
import type { Go } from './navigation'
import { paymentKey } from './Checkout'
import { CourseCover } from './Cover'
import { CategoryCarousel, type Category } from './CategoryCarousel'
import { LessonFacts } from './Lesson'
import { Active, Button, Empty, Failed, Field, s, Status, useResource } from './ui'

type Navigation = { api: Client; go: Go }

const priceChoices = [
  { value: 'all', label: 'courses.allPrices' },
  { value: 'free', label: 'common.free' },
  { value: 'paid', label: 'courses.paid' }
] as const

function HomeCategories({ api, go }: Navigation) {
  const categories = useResource<{ categories: Category[] }>(api, 'categories')
  if (!categories.data?.categories.length) return null
  return <View style={{ gap: 10 }}>
    <Text accessibilityRole="header" style={s.title}>{t('courses.topCategories')}</Text>
    <CategoryCarousel categories={categories.data.categories} onOpen={slug => go({ name: 'Courses', category: slug })} />
  </View>
}

function PreviewVideo({ url }: { url: string }) {
  const video = useMemo(() => parseVideo(url), [url])
  const player = useVideoPlayer(video.kind === 'file' ? video.url : '', source => { source.loop = false })
  if (video.kind === 'file') {
    return <VideoView player={player} nativeControls fullscreenOptions={{ enable: true }} accessibilityLabel={t('course.preview')}
      style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 10, backgroundColor: '#000' }} />
  }
  if (video.kind === 'embed') {
    return <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 10, overflow: 'hidden', backgroundColor: '#000' }}>
      <WebView source={{ uri: video.url }} javaScriptEnabled allowsFullscreenVideo allowsInlineMediaPlayback
        originWhitelist={['https://*']} style={{ flex: 1 }} />
    </View>
  }
  return null
}

export function Catalogue({ api, go, home, category }: Navigation & { home: boolean; category?: string }) {
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [priceFilter, setPriceFilter] = useState<typeof priceChoices[number]['value']>('all')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])
  const categoryParam = category ? `&category=${encodeURIComponent(category)}` : ''
  const cataloguePath = `courses?limit=20&search=${encodeURIComponent(term)}${categoryParam}`
  const priceParam = priceFilter === 'all' ? '' : `&price=${priceFilter}`
  const path = home ? 'courses?limit=4' : cataloguePath + priceParam
  const clearFilters = () => {
    if (category) { go('Courses'); return }
    setQuery('')
    setTerm('')
    setPriceFilter('all')
  }

  return <>
    <Text accessibilityRole="header" style={s.title}>{t('courses.explore')}</Text>
    {home && <HomeCategories api={api} go={go} />}
    {category && <Button secondary label={t('courses.showAll')} onPress={() => go('Courses')} />}
    {!home && <>
      <Field label={t('courses.search')} placeholder={t('courses.searchPlaceholder')} returnKeyType="search" autoCorrect={false} value={query} onChangeText={setQuery} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {priceChoices.map(({ value, label }) => <Button key={value} label={t(label)}
          selected={priceFilter === value} secondary={priceFilter !== value} onPress={() => setPriceFilter(value)} />)}
      </View>
    </>}
    <CatalogueResults key={path} api={api} go={go} path={path} home={home} term={term}
      filtered={priceFilter !== 'all'} clearFilters={clearFilters} />
  </>
}

function CatalogueResults({ api, go, path, home, term, filtered, clearFilters }: Navigation & {
  path: string; home: boolean; term: string; filtered: boolean; clearFilters: () => void
}) {
  const catalogue = useResource<CoursePage>(useMemo(() => pagedCatalogue(api), [api]), path)
  const [more, setMore] = useState({ courses: [] as Course[], hasMore: false, busy: false, error: '' })
  const first = catalogue.data
  const courses = first && joinPages(first.courses, more).courses
  const hasMore = !home && (more.courses.length ? more.hasMore : first?.hasMore)
  const loading = useRef(false)
  const loadMore = async () => {
    // A second tap arrives before the button is off.
    if (!courses || loading.current) return
    loading.current = true
    setMore({ ...more, busy: true, error: '' })
    try {
      const page = joinPages(courses, await api<CoursePage>(`${path}&offset=${courses.length}`))
      setMore({ ...page, busy: false, error: '' })
    } catch (e) {
      setMore({ ...more, busy: false, error: (e as Error).message })
    } finally { loading.current = false }
  }
  return <>
    <Status resource={catalogue} />
    {courses?.length === 0 && (term || filtered ?
      <Empty title={t('courses.noMatch')} text={term ? t('courses.noMatchText', { term }) : t('courses.noPriceMatch')}>
        <Button secondary label={t('courses.showAll')} onPress={clearFilters} />
      </Empty> :
      <Empty title={t('common.noCourses')} text={t('courses.emptyText')}><Button secondary label={t('common.checkAgain')} onPress={() => catalogue.load()} /></Empty>)}
    {courses?.map(course => <Pressable key={course.id} accessibilityRole="button"
      accessibilityLabel={`${course.title}, ${money(price(course))}`} onPress={() => go({ name: 'Course', id: course.id })}
      style={({ pressed }) => [s.card, pressed && { opacity: 0.6 }]}>
      <CourseCover course={course} />
      <Text style={s.muted}>{[course.categoryName, known('level', course.level)].filter(Boolean).join(' · ')}</Text>
      <Text style={s.title}>{course.title}</Text>
      <Text style={s.price}>{money(price(course))}</Text>
    </Pressable>)}
    <Failed error={more.error} />
    {hasMore && <Button secondary label={t(more.busy ? 'common.wait' : 'courses.more')} disabled={more.busy} onPress={loadMore} />}
    {home && !!courses?.length && <Button label={t('courses.seeAll')} onPress={() => go('Courses')} />}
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
  const facts = [known('level', course.level), minutes(lessons.reduce((sum, l) => sum + l.duration, 0)), t('course.lessons', { count: lessons.length }), course.instructorName]
  const preview = course.previewVideo ? parseVideo(course.previewVideo) : undefined
  return <>
    {preview && preview.kind !== 'unsupported' ? <PreviewVideo url={course.previewVideo!} /> : <CourseCover course={course} />}
    <Text accessibilityRole="header" style={s.hero}>{course.title}</Text>
    {!!course.subtitle && <Text style={s.text}>{course.subtitle}</Text>}
    <Text style={s.muted}>{facts.filter(Boolean).join(' · ')}</Text>
    <Text style={s.price} accessibilityLabel={course.price > price(course) ? `${money(price(course))}, ${t('course.oldPrice', { price: money(course.price) })}` : undefined}>{money(price(course))}{course.price > price(course) && <Text style={[s.muted, { textDecorationLine: 'line-through' }]}>  {money(course.price)}</Text>}</Text>
    {signedIn ? <Options api={api} course={course} go={go} /> : <Button label={t('course.signIn')} onPress={() => go('Sign in')} />}
    {!!course.description && <Text style={s.text}>{course.description}</Text>}
    <Points title={t('course.willLearn')} items={course.objectives} />
    <Points title={t('course.needs')} items={course.requirements} />
    <Text accessibilityRole="header" style={s.title}>{t('course.content')}</Text>
    {!lessons.length && <Text style={s.text}>{t('course.noLessons')}</Text>}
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
  if (mine.data?.enrollments.some(e => e.courseId === course.id)) return <Button label={t('common.continueLearning')} onPress={learn} />
  return <>
    <Status resource={mine} />{!mine.busy && <Status resource={lists} />}
    {!!error && <Text style={s.error}>{error}</Text>}
    {mine.data && lists.data && <>
      {price(course) === 0 ? <Button label={t(busy ? 'course.enrolling' : 'course.enroll')} disabled={busy} onPress={enroll} /> :
        <Button label={t(inCart ? 'course.viewCart' : 'course.addToCart')} disabled={lists.busy} onPress={async () => {
          if (inCart || await lists.load({ list: 'cart', courseId: course.id, add: true })) go('Cart')
        }} />}
      <Button secondary label={t(saved ? 'course.wishlistRemove' : 'course.wishlistAdd')} disabled={lists.busy}
        onPress={() => lists.load({ list: 'wishlist', courseId: course.id, add: !saved })} />
    </>}
  </>
}

/** A small cover and title that opens the course. */
export function CourseLine({ course, note, onPress }: { course: Partial<Course>; note?: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={[course.title, note].filter(Boolean).join(', ')} onPress={onPress}
    style={({ pressed }) => [s.row, { justifyContent: 'flex-start', gap: 12, opacity: pressed ? 0.6 : 1 }]}>
    <CourseCover compact course={course} />
    <View style={{ flex: 1 }}><Text style={s.title}>{course.title ?? t('common.course')}</Text>{!!note && <Text style={s.text}>{note}</Text>}</View>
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
  return <Empty title={t('cart.pending')} text={t('cart.pendingText')}>
    <Button label={t('cart.pendingCheck')} onPress={() => go({ name: 'Checkout', ids })} /></Empty>
}

export function Saved({ api, go, cart, userId }: Navigation & { cart: boolean; userId: string }) {
  const lists = useResource<Lists>(api, 'me/lists')
  const list = cart ? 'cart' : 'wishlist'
  const rows = lists.data?.[list] ?? []
  const pending = usePendingPayment(userId)
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t(cart ? 'page.Cart' : 'page.Wishlist')}</Text>
    {cart && <PendingPayment userId={userId} go={go} ids={rows.map(c => c.id)} />}
    <Status resource={lists} />
    {lists.data && !rows.length && <Empty title={t(cart ? 'cart.empty' : 'cart.wishlistEmpty')} text={t(cart ? 'cart.emptyText' : 'cart.wishlistEmptyText')}>
      <Button secondary label={t('common.findCourse')} onPress={() => go('Courses')} /></Empty>}
    {rows.map(c => <View key={c.id} style={s.card}>
      <CourseLine course={c} note={money(price(c))} onPress={() => go({ name: 'Course', id: c.id })} />
      {!cart && price(c) > 0 && <Button disabled={lists.busy} label={t('course.addToCart')} onPress={async () => {
        if (await lists.load({ list: 'cart', courseId: c.id, add: true })) go('Cart')
      }} />}
      <Button secondary disabled={lists.busy} label={t('common.remove')} onPress={() => lists.load({ list, courseId: c.id, add: false })} />
    </View>)}
    {cart && Platform.OS === 'android' && !!rows.length && <Button
      label={language() === 'ha' ? 'Duba farashi a Google Play' : 'View Google Play prices'}
      onPress={() => go({ name: 'Checkout', ids: rows.map(c => c.id) })} />}
    {cart && Platform.OS !== 'android' && !pending && !!rows.length && <Button disabled={lists.busy} label={t('cart.checkout', { total: money(rows.reduce((sum, c) => sum + price(c), 0)) })}
      onPress={() => go({ name: 'Checkout', ids: rows.map(c => c.id) })} />}
  </>
}

export function Purchases({ api }: { api: Client }) {
  type Order = { id: string; status: string; total: number; createdAt: string; items: { title: string }[] }
  const orders = useResource<{ orders: Order[] }>(api, 'me/orders')
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('orders.title')}</Text><Status resource={orders} />
    {orders.data?.orders.length === 0 && <Empty title={t('orders.empty')} text={t('orders.emptyText')} />}
    {orders.data?.orders.map(o => <View key={o.id} style={s.card}>
      <Text style={s.title}>{o.items.map(i => i.title).join(', ')}</Text>
      <Text style={s.text}>{date(o.createdAt)} · {money(o.total)} · {known('order', o.status)}</Text>
    </View>)}
  </>
}
