import React, { useContext, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import type { Client } from './api'
import { dateTime, t } from './i18n'
import { Active, Button, Empty, Field, s, Status, useResource } from './ui'

type Work = {
  id: string; course: string; title: string; description: string; status: string; deadline?: string; points: number
  submissions: { text: string; link?: string; grade: number | null; feedback?: string }[]
}

export function Assignments({ api, calendar }: { api: Client; calendar: boolean }) {
  const work = useResource<Work[]>(api, 'me/assignments')
  const items = work.data?.filter(a => !calendar || (a.deadline && !a.submissions.length && a.status === 'open'))
  return <>
    <Text style={s.hero}>{t(calendar ? 'work.calendar' : 'page.Assignments')}</Text>
    <Status resource={work} />
    {items?.length === 0 && <Empty title={t(calendar ? 'work.noDeadlines' : 'work.empty')} text={t('work.emptyText')} />}
    {items?.map(a => <Assignment key={a.id} item={a} busy={work.busy} submit={work.load} />)}
  </>
}

function Assignment({ item, busy, submit }: { item: Work; busy: boolean; submit: (body: object) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [link, setLink] = useState('')
  const answer = item.submissions[0]
  const closed = item.status !== 'open' || (item.deadline && Date.parse(item.deadline) <= Date.now())
  return <View style={s.card}>
    <Text style={s.muted}>{item.course} · {item.deadline ? dateTime(item.deadline) : t('work.noDeadline')}</Text>
    <Text style={s.title}>{item.title}</Text><Text style={s.text}>{item.description}</Text>
    {answer ? <>
      <Text style={s.text}>{answer.text} {answer.link}</Text>
      <Text style={s.title}>{answer.grade == null ? t('work.awaitingGrade') : `${answer.grade}/${item.points}`}</Text>
      {!!answer.feedback && <Text style={s.text}>{answer.feedback}</Text>}
    </> : closed ? <Text style={s.error}>{t('work.closed')}</Text> : <>
      <Field multiline label={t('common.yourAnswer')} placeholder={t('common.typeAnswer')} value={text} onChangeText={setText} />
      <Field label={t('work.link')} placeholder="https://…" keyboardType="url" autoCorrect={false} autoCapitalize="none" value={link} onChangeText={setLink} />
      <Button label={t('work.submit')} disabled={busy || !(text.trim() || link.trim())}
        onPress={() => submit({ action: 'submit', assignmentId: item.id, text, link })} />
    </>}
  </View>
}

type Forum = {
  courses: { id: string; title: string }[]
  topics: { id: string; courseId: string; author: string; title: string; body: string
    answers: { id: string; text: string; author: string }[] }[]
}

function Composer({ send, busy, label, field }: { send: (body: string) => Promise<boolean>; busy: boolean; label: string; field: string }) {
  const [body, setBody] = useState('')
  return <>
    <Field multiline label={field} placeholder={t('message.write')} editable={!busy} value={body} onChangeText={setBody} />
    <Button label={label} disabled={busy || !body.trim()} onPress={async () => {
      if (await send(body)) setBody('')
    }} />
  </>
}

export function Discussions({ api }: { api: Client }) {
  const forum = useResource<Forum>(api, 'me/forum')
  const [course, select] = useState('')
  const [title, setTitle] = useState('')
  const active = course || forum.data?.courses[0]?.id
  return <>
    <Text style={s.hero}>{t('page.Community')}</Text><Status resource={forum} />
    {forum.data?.courses.length === 0 && <Empty title={t('forum.empty')} text={t('forum.emptyText')} />}
    {forum.data?.courses.map(c => <Button key={c.id} label={c.title} secondary={active !== c.id}
      onPress={() => { select(c.id); setTitle('') }} />)}
    {active && <View key={active} style={s.card}>
      <Field label={t('forum.question')} placeholder={t('forum.questionPlaceholder')} value={title} onChangeText={setTitle} />
      <Composer field={t('forum.details')} label={t('forum.ask')} busy={forum.busy} send={async body => {
        const ok = await forum.load({ action: 'post', title, courseId: active, body })
        if (ok) setTitle('')
        return ok
      }} />
    </View>}
    {forum.data?.topics.filter(topic => topic.courseId === active).map(topic => <View key={topic.id} style={s.card}>
      <Text style={s.title}>{topic.title}</Text><Text style={s.text}>{topic.author}: {topic.body}</Text>
      {topic.answers.map(a => <Text style={s.text} key={a.id}>{a.author}: {a.text}</Text>)}
      <Composer field={t('forum.yourReply')} label={t('forum.reply')} busy={forum.busy} send={body => forum.load({ action: 'reply', discussionId: topic.id, body })} />
    </View>)}
  </>
}

type Mail = {
  contacts: { id: string; name: string; unread: number }[]
  messages: { id: string; fromId: string; text: string; createdAt: string }[]
}

export function Messages({ api, userId }: { api: Client; userId: string }) {
  const [peer, select] = useState('')
  const mail = useResource<Mail>(api, `me/messages?peer=${encodeURIComponent(peer)}`)
  const active = useContext(Active)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => void mail.refresh(), 15000)
    return () => clearInterval(timer)
  }, [active, mail.refresh])
  return <>
    <Text style={s.hero}>{t('page.Messages')}</Text><Status resource={mail} />
    {mail.data?.contacts.length === 0 && <Empty title={t('message.empty')} text={t('message.emptyText')} />}
    {mail.data?.contacts.map(c => <Button key={c.id} label={`${c.name}${c.unread ? ` (${c.unread})` : ''}`}
      disabled={mail.busy} secondary={peer !== c.id} onPress={() => select(c.id)} />)}
    {mail.data?.messages.map(m => <View key={m.id} style={[s.card, m.fromId === userId && { backgroundColor: '#E5EFE5' }]}>
      <Text style={s.text}>{m.text}</Text>
      <Text style={s.muted}>{dateTime(m.createdAt)}</Text>
    </View>)}
    {!!peer && <Composer key={peer} field={t('message.yours')} label={t('message.send')} busy={mail.busy} send={text => mail.load({ peer, text })} />}
  </>
}
