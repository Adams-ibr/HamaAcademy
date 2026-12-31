import React, { useContext, useEffect, useRef, useState } from 'react'
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, Text, View } from 'react-native'
import type { Client } from './api'
import { dateTime, t } from './i18n'
import type { Go } from './navigation'
import { Active, Button, Empty, Failed, Field, s, Status, useLeaveGuard, useResource } from './ui'
import { useTheme } from './theme'

/** Sends something. The reason goes to `fail` when that did not work. */
type Send<T> = (body: T, fail: (message: string) => void) => Promise<boolean>

type Work = {
  id: string; course: string; title: string; description: string; status: string; deadline?: string; points: number
  submissions: { text: string; link?: string; grade: number | null; feedback?: string }[]
}

export function Assignments({ api, calendar }: { api: Client; calendar: boolean }) {
  const work = useResource<Work[]>(api, 'me/assignments')
  const items = work.data?.filter(a => !calendar || (a.deadline && !a.submissions.length && a.status === 'open'))
  const [drafts, setDrafts] = useState<Record<string, boolean>>({})
  useLeaveGuard(Object.values(drafts).includes(true) && {
    title: t('work.leaveTitle'), message: t('work.leaveText'), leave: t('common.leave'), stay: t('work.stay')
  })
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t(calendar ? 'work.calendar' : 'page.Assignments')}</Text>
    <Status resource={work} />
    {items?.length === 0 && <Empty title={t(calendar ? 'work.noDeadlines' : 'work.empty')} text={t('work.emptyText')} />}
    {items?.map(a => <Assignment key={a.id} item={a} busy={work.busy} submit={work.load}
      draft={started => setDrafts(prev => ({ ...prev, [a.id]: started }))} />)}
  </>
}

function Assignment({ item, busy, submit, draft }: { item: Work; busy: boolean; submit: Send<object>; draft: (started: boolean) => void }) {
  const [text, setText] = useState('')
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const answer = item.submissions[0]
  const started = !answer && !!(text.trim() || link.trim())
  useEffect(() => draft(started), [started])
  const closed = item.status !== 'open' || (item.deadline && Date.parse(item.deadline) <= Date.now())
  return <View style={s.card}>
    <Text style={s.muted}>{item.course} · {item.deadline ? dateTime(item.deadline) : t('work.noDeadline')}</Text>
    <Text style={s.title}>{item.title}</Text><Text style={s.text}>{item.description}</Text>
    {answer ? <>
      <Text style={s.text}>{[answer.text, answer.link].filter(Boolean).join(' ')}</Text>
      <Text style={s.title}>{answer.grade == null ? t('work.awaitingGrade') : `${answer.grade}/${item.points}`}</Text>
      {!!answer.feedback && <Text style={s.text}>{answer.feedback}</Text>}
    </> : closed ? <Text style={s.error}>{t('work.closed')}</Text> : <>
      <Field multiline label={t('common.yourAnswer')} placeholder={t('common.typeAnswer')} value={text} onChangeText={setText} />
      <Field label={t('work.link')} placeholder="https://…" keyboardType="url" autoCorrect={false} autoCapitalize="none" value={link} onChangeText={setLink} />
      <Failed error={error} />
      <Button label={t('work.submit')} disabled={busy || !started} onPress={() => {
        setError('')
        void submit({ action: 'submit', assignmentId: item.id, text, link }, setError)
      }} />
    </>}
  </View>
}

type Forum = {
  courses: { id: string; title: string }[]
  topics: { id: string; courseId: string; author: string; title: string; body: string
    answers: { id: string; text: string; author: string }[] }[]
}

/** `short` keeps it low, for a screen where it stays in view. */
function Composer({ send, busy, label, field, short }: { send: Send<string>; busy: boolean; label: string; field: string; short?: boolean }) {
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  return <>
    <Field multiline label={field} placeholder={t('message.write')} editable={!busy} value={body} onChangeText={setBody}
      style={short && { minHeight: 48, maxHeight: 120 }} />
    <Failed error={error} />
    <Button label={label} disabled={busy || !body.trim()} onPress={async () => {
      setError('')
      if (await send(body, setError)) setBody('')
    }} />
  </>
}

export function Discussions({ api }: { api: Client }) {
  const forum = useResource<Forum>(api, 'me/forum')
  const [course, select] = useState('')
  const [title, setTitle] = useState('')
  const active = course || forum.data?.courses[0]?.id
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('page.Community')}</Text><Status resource={forum} />
    {forum.data?.courses.length === 0 && <Empty title={t('forum.empty')} text={t('forum.emptyText')} />}
    {forum.data?.courses.map(c => <Button key={c.id} label={c.title} selected={active === c.id} secondary={active !== c.id}
      onPress={() => { select(c.id); setTitle('') }} />)}
    {active && <View key={active} style={s.card}>
      <Field label={t('forum.question')} placeholder={t('forum.questionPlaceholder')} value={title} onChangeText={setTitle} />
      <Composer field={t('forum.details')} label={t('forum.ask')} busy={forum.busy} send={async (body, fail) => {
        const ok = await forum.load({ action: 'post', title, courseId: active, body }, fail)
        if (ok) setTitle('')
        return ok
      }} />
    </View>}
    {forum.data?.topics.filter(topic => topic.courseId === active).map(topic => <View key={topic.id} style={s.card}>
      <Text style={s.title}>{topic.title}</Text><Text style={s.text}>{topic.author}: {topic.body}</Text>
      {topic.answers.map(a => <Text style={s.text} key={a.id}>{a.author}: {a.text}</Text>)}
      <Composer field={t('forum.yourReply')} label={t('forum.reply')} busy={forum.busy} send={(body, fail) => forum.load({ action: 'reply', discussionId: topic.id, body }, fail)} />
    </View>)}
  </>
}

type Mail = {
  contacts: { id: string; name: string; unread: number }[]
  messages: { id: string; fromId: string; text: string; createdAt: string }[]
}

/** New messages arrive while the screen is in view. */
function usePolling(refresh: () => Promise<void>) {
  const active = useContext(Active)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => void refresh(), 15000)
    return () => clearInterval(timer)
  }, [active, refresh])
}

export function Messages({ api, go }: { api: Client; go: Go }) {
  const mail = useResource<Mail>(api, 'me/messages')
  usePolling(mail.refresh)
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('page.Messages')}</Text><Status resource={mail} />
    {mail.data?.contacts.length === 0 && <Empty title={t('message.empty')} text={t('message.emptyText')} />}
    {mail.data?.contacts.map(c => <Button key={c.id} label={`${c.name}${c.unread ? ` (${c.unread})` : ''}`}
      secondary onPress={() => go({ name: 'Chat', id: c.id })} />)}
  </>
}

/** One conversation. It opens at the newest message, and stays there unless the student scrolls up. */
export function Chat({ api, id, userId }: { api: Client; id: string; userId: string }) {
  const { palette } = useTheme()
  const mail = useResource<Mail>(api, `me/messages?peer=${encodeURIComponent(id)}`)
  usePolling(mail.refresh)
  const list = useRef<ScrollView>(null)
  const atEnd = useRef(true)
  // The new rows are laid out one frame after the size is reported.
  const follow = () => { if (atEnd.current) requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false })) }
  /** Only the student's own scrolling counts. The list also reports a scroll when it grows. */
  const scrolled = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    atEnd.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 80
  }
  const name = mail.data?.contacts.find(c => c.id === id)?.name ?? t('page.Messages')
  return <>
    <Text accessibilityRole="header" style={[s.title, { paddingHorizontal: 18, paddingBottom: 8 }]}>{name}</Text>
    <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled"
      onLayout={follow} onContentSizeChange={follow} onScrollEndDrag={scrolled} onMomentumScrollEnd={scrolled}>
      {!mail.data && <Status resource={mail} />}
      {mail.data?.messages.map(m => <View key={m.id} accessible style={[s.card, m.fromId === userId && { backgroundColor: palette.messageMine }]}>
        <Text style={s.text}>{m.text}</Text>
        <Text style={s.muted}>{m.fromId === userId ? t('message.you') : name} · {dateTime(m.createdAt)}</Text>
      </View>)}
    </ScrollView>
    {!!mail.data && <View style={s.foot}><Composer short field={t('message.yours')} label={t('message.send')} busy={mail.busy} send={(text, fail) => {
      atEnd.current = true
      return mail.load({ peer: id, text }, fail)
    }} /></View>}
  </>
}
