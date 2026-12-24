import React, { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import type { Client } from './api'
import { Button, Field, s, Status, useResource } from './ui'

type Work = {
  id: string; course: string; title: string; description: string; status: string; deadline?: string; points: number
  submissions: { text: string; link?: string; grade: number | null; feedback?: string }[]
}

export function Assignments({ api, calendar }: { api: Client; calendar: boolean }) {
  const work = useResource<Work[]>(api, 'me/assignments')
  const items = work.data?.filter(a => !calendar || (a.deadline && !a.submissions.length && a.status === 'open'))
  return <>
    <Text style={s.hero}>{calendar ? 'Deadline calendar' : 'Assignments'}</Text>
    <Status resource={work} />
    {items?.length === 0 && <Text style={s.text}>No {calendar ? 'outstanding deadlines' : 'assignments'}.</Text>}
    {items?.map(a => <Assignment key={a.id} item={a} busy={work.busy} submit={work.load} />)}
  </>
}

function Assignment({ item, busy, submit }: { item: Work; busy: boolean; submit: (body: object) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [link, setLink] = useState('')
  const answer = item.submissions[0]
  const closed = item.status !== 'open' || (item.deadline && Date.parse(item.deadline) <= Date.now())
  return <View style={s.card}>
    <Text style={s.muted}>{item.course} · {item.deadline ? new Date(item.deadline).toLocaleString() : 'No deadline'}</Text>
    <Text style={s.title}>{item.title}</Text><Text style={s.text}>{item.description}</Text>
    {answer ? <>
      <Text style={s.text}>{answer.text} {answer.link}</Text>
      <Text style={s.title}>{answer.grade == null ? 'Awaiting grade' : `${answer.grade}/${item.points}`}</Text>
      {!!answer.feedback && <Text style={s.text}>{answer.feedback}</Text>}
    </> : closed ? <Text style={s.error}>Submissions closed</Text> : <>
      <Field multiline placeholder="Your answer" value={text} onChangeText={setText} />
      <Field placeholder="Link to your work" autoCapitalize="none" value={link} onChangeText={setLink} />
      <Button label="Submit assignment" disabled={busy || !(text.trim() || link.trim())}
        onPress={() => submit({ action: 'submit', assignmentId: item.id, text, link })} />
    </>}
  </View>
}

type Forum = {
  courses: { id: string; title: string }[]
  topics: { id: string; courseId: string; author: string; title: string; body: string
    answers: { id: string; text: string; author: string }[] }[]
}

function Composer({ send, busy, label }: { send: (body: string) => Promise<boolean>; busy: boolean; label: string }) {
  const [body, setBody] = useState('')
  return <>
    <Field multiline placeholder="Write a message" editable={!busy} value={body} onChangeText={setBody} />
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
    <Text style={s.hero}>Community</Text><Status resource={forum} />
    {forum.data?.courses.length === 0 && <Text style={s.text}>Enroll in a course to join its discussion.</Text>}
    {forum.data?.courses.map(c => <Button key={c.id} label={c.title} secondary={active !== c.id}
      onPress={() => { select(c.id); setTitle('') }} />)}
    {active && <View key={active} style={s.card}>
      <Field placeholder="Question title" value={title} onChangeText={setTitle} />
      <Composer label="Ask question" busy={forum.busy} send={async body => {
        const ok = await forum.load({ action: 'post', title, courseId: active, body })
        if (ok) setTitle('')
        return ok
      }} />
    </View>}
    {forum.data?.topics.filter(t => t.courseId === active).map(t => <View key={t.id} style={s.card}>
      <Text style={s.title}>{t.title}</Text><Text style={s.text}>{t.author}: {t.body}</Text>
      {t.answers.map(a => <Text style={s.text} key={a.id}>{a.author}: {a.text}</Text>)}
      <Composer label="Reply" busy={forum.busy} send={body => forum.load({ action: 'reply', discussionId: t.id, body })} />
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
  useEffect(() => {
    if (mail.busy) return
    const timer = setTimeout(() => void mail.load(), 15000)
    return () => clearTimeout(timer)
  }, [mail.busy, mail.load])
  return <>
    <Text style={s.hero}>Messages</Text><Status resource={mail} />
    {mail.data?.contacts.length === 0 && <Text style={s.text}>Contacts appear after enrollment.</Text>}
    {mail.data?.contacts.map(c => <Button key={c.id} label={`${c.name}${c.unread ? ` (${c.unread})` : ''}`}
      disabled={mail.busy} secondary={peer !== c.id} onPress={() => select(c.id)} />)}
    {mail.data?.messages.map(m => <View key={m.id} style={[s.card, m.fromId === userId && { backgroundColor: '#E5EFE5' }]}>
      <Text style={s.text}>{m.text}</Text>
      <Text style={s.muted}>{new Date(m.createdAt).toLocaleString()}</Text>
    </View>)}
    {!!peer && <Composer key={peer} label="Send" busy={mail.busy} send={text => mail.load({ peer, text })} />}
  </>
}
