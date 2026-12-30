import React, { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { useEventListener } from 'expo'
import { useVideoPlayer, VideoView } from 'expo-video'
import { WebView } from 'react-native-webview'
import Ionicons from '@expo/vector-icons/Ionicons'
import type { Client, Lesson } from './api'
import { studySession } from './course'
import { t } from './i18n'
import { articlePage, hasPlayer, isExternal, isHtml, minutes, paragraphs, parseVideo, playerPage, resign, unsigned } from './media'
import type { Go } from './navigation'
import { CourseCover } from './Cover'
import { Active, Button, Empty, openExternal, s, Status, useResource } from './ui'
import { useTheme } from './theme'

const kinds = {
  video: 'play-circle-outline', audio: 'headset-outline', article: 'document-text-outline', pdf: 'document-attach-outline',
  quiz: 'help-circle-outline', exam: 'ribbon-outline', assignment: 'create-outline', project: 'construct-outline',
  lesson: 'document-text-outline'
} as const
const kind = (type: string) => Object.hasOwn(kinds, type) ? type as keyof typeof kinds : 'lesson'
const facts = (lesson: { type: string; duration?: number }) => [t(`lesson.${kind(lesson.type)}`), minutes(lesson.duration)].filter(Boolean).join(' · ')

/** One line of a syllabus. It opens the lesson only when it is given somewhere to go. */
export function LessonFacts({ lesson, done, current, onPress }: {
  lesson: { title: string; type: string; duration?: number }; done?: boolean; current?: boolean; onPress?: () => void
}) {
  const { palette } = useTheme()
  const label = [lesson.title, facts(lesson), done && t('lesson.isDone'), current && t('lesson.lastOpened')].filter(Boolean).join(', ')
  return <Pressable accessible accessibilityLabel={label} accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress}
    style={({ pressed }) => [s.row, { minHeight: 52, justifyContent: 'flex-start', gap: 12, opacity: pressed ? 0.6 : 1 }]}>
    <Ionicons name={done ? 'checkmark-circle' : kinds[kind(lesson.type)]} size={24} color={palette.green} />
    <View style={{ flex: 1 }}>
      <Text style={[s.text, { color: palette.title, fontWeight: current ? '800' : '600' }]}>{lesson.title}</Text>
      <Text style={s.muted}>{facts(lesson)}</Text>
    </View>
    {!!onPress && <Ionicons name="chevron-forward" size={18} color={palette.tabInactive} />}
  </Pressable>
}

/** Keeps the content younger than the media links in it for as long as the screen is open. */
function useStudy(api: Client, id: string, force: boolean) {
  const session = useMemo(() => studySession(api, id), [api, id])
  const state = useSyncExternalStore(session.subscribe, session.get)
  const active = useContext(Active)
  const forced = useRef(force)
  useEffect(() => {
    if (!active) return
    void session.load(forced.current)
    forced.current = false
    const timer = setInterval(() => void session.load(), 60000)
    const sub = AppState.addEventListener('change', next => { if (next === 'active') void session.load() })
    return () => { clearInterval(timer); sub.remove() }
  }, [session, active])
  return { session, ...state, status: { busy: state.loading && !state.course, error: state.error && state.closed ? t('lesson.closed') : state.error, load: () => session.load(true) } }
}

function Unsaved({ study }: { study: ReturnType<typeof useStudy> }) {
  if (study.closed) return <Text accessibilityLiveRegion="polite" style={s.error}>{t('lesson.closed')}</Text>
  if (!study.unsaved) return null
  return <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
    <Text style={s.error}>{t('lesson.unsaved')} {study.unsaved}</Text>
    <Button secondary label={t('lesson.saveAgain')} onPress={() => study.session.save()} />
  </View>
}

type Props = { api: Client; go: Go; id: string; force: boolean }

export function Contents({ api, go, id, force }: Props) {
  const study = useStudy(api, id, force)
  const { palette } = useTheme()
  const { course, enrollment, done } = study
  const active = useContext(Active)
  useEffect(() => { if (active) void study.session.renew() }, [active, study.session])
  const quizzes = useResource<{ assessments: { id: string; courseId: string; title: string; passed: boolean }[] }>(api, 'me/assessments')
  if (!course) return <><Status resource={study.status} />
    {!!study.error && <Button secondary label={t('lesson.viewCourse')} onPress={() => go({ name: 'Course', id })} />}</>
  const lessons = study.session.lessons()
  const current = lessons.find(l => l.id === enrollment?.currentLessonId)
  const next = current && !done.includes(current.id) ? current : lessons.find(l => !done.includes(l.id)) ?? lessons[0]
  const progress = enrollment?.progress ?? 0
  const mine = quizzes.data?.assessments.filter(a => a.courseId === id) ?? []
  return <>
    <CourseCover course={course} />
    <Text accessibilityRole="header" style={s.hero}>{course.title}</Text>
    <Text style={s.muted}>{t('lesson.percent', { percent: progress })} · {t('lesson.count', { done: done.length, total: lessons.length })}</Text>
    <View accessible={false} style={{ height: 8, borderRadius: 4, backgroundColor: palette.border }}>
      <View style={{ height: 8, borderRadius: 4, width: `${Math.min(100, progress)}%`, backgroundColor: palette.green }} /></View>
    <Unsaved study={study} />
    {next ? <Button label={t(progress >= 100 ? 'lesson.review' : done.length || current ? 'lesson.continue' : 'lesson.start', { title: next.title })}
      onPress={() => go({ name: 'Lesson', id, lesson: next.id })} /> :
      <Empty title={t('lesson.none')} text={t('lesson.noneText')} />}
    {enrollment?.certificateIssued && <Button secondary label={t('lesson.viewCertificate')} onPress={() => go('Certificates')} />}
    {course.sections.map(section => <View key={section.id} style={s.card}>
      <Text style={s.title}>{section.title}</Text>
      {section.lessons.map(l => <LessonFacts key={l.id} lesson={l} done={done.includes(l.id)} current={current?.id === l.id}
        onPress={() => go({ name: 'Lesson', id, lesson: l.id })} />)}
    </View>)}
    {!!mine.length && <View style={s.card}><Text style={s.title}>{t('page.Assessments')}</Text>
      {mine.map(a => <Button key={a.id} secondary label={a.passed ? `✓ ${a.title}` : a.title} onPress={() => go('Assessments')} />)}</View>}
    <Button label={t('page.Assignments')} secondary onPress={() => go('Assignments')} />
    <Button label={t('lesson.discussions')} secondary onPress={() => go('Community')} />
  </>
}

const site = 'https://www.hamaacademy.com/'

/**
 * A page built by media.ts. Scripting is on only for the players inside frames, and the page's own policy
 * stops anything written into a lesson. There is no bridge to the app, and the page is never given the token.
 */
function LessonPage({ html, open }: { html: string; open: (url: string) => void }) {
  const player = hasPlayer(html)
  const web = useRef<WebView>(null)
  const [copy, setCopy] = useState(0)
  const asked = useRef(0)
  const leave = (url: string) => { asked.current = Date.now(); open(url) }
  return <WebView key={copy} ref={web} source={{ html, baseUrl: site }} style={{ flex: 1, backgroundColor: 'transparent' }}
    javaScriptEnabled={player} allowsProtectedMedia={player}
    // Open to all so that every link reaches the check below. Others would go straight to the system.
    originWhitelist={['*']}
    onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
      // Android leaves isTopFrame out, and asks only about the page itself. iOS also asks about the first load.
      if (url.startsWith('about:') || isTopFrame === false || (Platform.OS === 'ios' && url === site)) return true
      leave(url)
      return false
    }}
    // Android waits only 250 ms for the answer above and then follows the link. The lesson is put back.
    onNavigationStateChange={({ url }) => {
      if (!isExternal(url) || url.split('#')[0] === site) return
      web.current?.stopLoading()
      setCopy(value => value + 1)
      if (Date.now() - asked.current > 3000) leave(url)
    }}
    onOpenWindow={({ nativeEvent }) => leave(nativeEvent.targetUrl)}
    allowsFullscreenVideo allowsInlineMediaPlayback thirdPartyCookiesEnabled={false} setBuiltInZoomControls={false} />
}

const screen = { width: '100%', aspectRatio: 16 / 9, backgroundColor: 'black' } as const

function Problem({ text, url, retry }: { text: string; url?: string; retry?: () => void }) {
  return <View style={{ padding: 18, gap: 8 }}>
    <Text accessibilityLiveRegion="polite" style={s.error}>{text}</Text>
    {!!retry && <Button label={t('common.retry')} onPress={retry} />}
    {!!url && <Button secondary label={t('lesson.openBrowser')} onPress={() => openExternal(url)} />}
  </View>
}

/** Keeps playing the link it started with. When that stops working, it asks for the current one and carries on. */
function Media({ url, renew }: { url: string; renew: () => Promise<string | undefined> }) {
  const [source, setSource] = useState(url)
  const [failed, setFailed] = useState(false)
  const at = useRef(0)
  const renewed = useRef(false)
  const active = useContext(Active)
  const player = useVideoPlayer(source, p => { if (at.current) p.currentTime = at.current })
  const retry = async () => {
    const next = await renew()
    if (next && next !== source) { setFailed(false); setSource(next) }
    else setFailed(true)
  }
  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay') { renewed.current = false; setFailed(false) }
    if (status !== 'error') return
    at.current = player.currentTime || at.current
    if (renewed.current) return setFailed(true)
    renewed.current = true
    void retry()
  })
  useEffect(() => { if (!active) player.pause() }, [active, player])
  if (failed) return <Problem text={t('lesson.mediaFailed')} url={source} retry={async () => {
    const next = await renew()
    setFailed(false)
    if (next && next !== source) setSource(next)
    else player.replace(source)
  }} />
  return <VideoView player={player} nativeControls fullscreenOptions={{ enable: true }} style={screen} />
}

function Player({ url, renew, open }: { url?: string; renew: () => Promise<string | undefined>; open: (url: string) => void }) {
  const video = useMemo(() => parseVideo(url), [url])
  const active = useContext(Active)
  if (video.kind === 'file') return <Media url={video.url} renew={renew} />
  if (video.kind === 'unsupported') return <Problem text={t(`video.${video.reason}`)} url={video.open} />
  // Taken down while another screen is on top, so that it does not keep talking.
  return <View style={screen}>{active && <LessonPage html={playerPage(video.url)} open={open} />}</View>
}

export function LessonScreen({ api, go, id, force, lesson: lessonId }: Props & { lesson: string }) {
  const study = useStudy(api, id, force)
  const { palette } = useTheme()
  const { session, course, done } = study
  const lessons = session.lessons()
  const index = lessons.findIndex(l => l.id === lessonId)
  const lesson = lessons[index]
  useEffect(() => { if (lesson) session.open(lesson.id) }, [session, lesson?.id])
  const find = useCallback(() => session.lessons().find(l => l.id === lessonId), [session, lessonId])
  const open = useCallback(async (url: string) => {
    await session.load()
    await openExternal(resign(url, find() ?? {}))
  }, [session, find])
  const contents = () => go({ name: 'Contents', id })
  if (!lesson) return <View style={s.body}>
    <Status resource={study.status} />
    {course ? <Empty title={t('lesson.notFound')} text={t('lesson.notFoundText')}><Button label={t('lesson.all')} onPress={contents} /></Empty> :
      !!study.error && <Button secondary label={t('lesson.viewCourse')} onPress={() => go({ name: 'Course', id })} />}
  </View>
  const previous = lessons[index - 1]
  const next = lessons[index + 1]
  const show = (to: Lesson) => go({ name: 'Lesson', id, lesson: to.id })
  const finished = done.includes(lesson.id)
  return <View style={{ flex: 1 }}>
    {(!!lesson.videoUrl || lesson.type === 'video' || lesson.type === 'audio') && <Player key={lesson.id} url={lesson.videoUrl} open={open}
      renew={async () => { await session.load(true); return find()?.videoUrl }} />}
    <Body key={`text-${lesson.id}`} lesson={lesson} go={go} open={open} position={t('lesson.position', { number: index + 1, total: lessons.length })} />
    <View style={s.foot}>
      <Unsaved study={study} />
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('lesson.previous')} accessibilityState={{ disabled: !previous }} disabled={!previous}
          onPress={() => show(previous)} style={[s.icon, { opacity: previous ? 1 : 0.3 }]}><Ionicons name="chevron-back" size={24} color={palette.green} /></Pressable>
        <View style={{ flex: 1 }}><Button secondary={finished} disabled={finished} label={t(finished ? 'lesson.completed' : 'lesson.complete')} onPress={() => session.complete(lesson.id)} /></View>
        <View style={{ flex: 1 }}><Button secondary={!finished} label={t(next ? 'lesson.next' : 'lesson.all')} onPress={() => next ? show(next) : contents()} /></View>
      </View>
    </View>
  </View>
}

function Body({ lesson, position, go, open }: { lesson: Lesson; position: string; go: Go; open: (url: string) => void }) {
  const active = useContext(Active)
  const { dark } = useTheme()
  const content = lesson.content ?? ''
  // New signatures alone must not reload a page the student is reading. Its links are renewed when they are opened.
  const html = useMemo(() => isHtml(content) ? articlePage(content, dark) : '', [unsigned(content), dark])
  const heading = <View style={{ gap: 4 }}>
    <Text style={s.muted}>{position} · {facts(lesson)}</Text>
    <Text accessibilityRole="header" style={s.title}>{lesson.title}</Text>
  </View>
  const extras = <>
    {!!lesson.videoUrl && parseVideo(lesson.videoUrl).kind === 'embed' && <Button secondary label={t('lesson.openVideo')} onPress={() => open(lesson.videoUrl!)} />}
    {lesson.resourceUrl?.startsWith('https://') && <Button secondary label={t(lesson.type === 'pdf' ? 'lesson.openPdf' : 'lesson.openResource')} onPress={() => open(lesson.resourceUrl!)} />}
    {['quiz', 'exam'].includes(lesson.type) && <Button label={t('lesson.openAssessments')} onPress={() => go('Assessments')} />}
    {['assignment', 'project'].includes(lesson.type) && <Button label={t('lesson.openAssignments')} onPress={() => go('Assignments')} />}
  </>
  if (html) return <View style={{ flex: 1 }}>
    <View style={{ padding: 18, paddingBottom: 6 }}>{heading}</View>
    <View style={{ flex: 1 }}>{(active || !/<(?:iframe|video|audio)\b/i.test(html)) && <LessonPage html={html} open={open} />}</View>
    <View style={{ paddingHorizontal: 18, gap: 6 }}>{extras}</View>
  </View>
  const text = paragraphs(content)
  return <ScrollView style={{ flex: 1 }} contentContainerStyle={s.body}>
    {heading}
    {text.map((paragraph, i) => <Text key={i} selectable style={s.reading}>{paragraph}</Text>)}
    {!text.length && lesson.type === 'article' && <Text style={s.text}>{t('lesson.noText')}</Text>}
    {extras}
  </ScrollView>
}
