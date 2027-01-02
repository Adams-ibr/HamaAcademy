import { useMemo, useState, useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  Award, BookOpen, CheckCircle2, ChevronDown, Clock, FileText, Globe, Heart,
  Info, ListVideo, MessageSquare, PlayCircle, Users
} from 'lucide-react'
import type { AdminCourse, PublicInstructor } from '../lib/api/auth'
import { Course } from '../lib/types'
import { useApp } from '../lib/store'
import { CourseCard, CoursePreviewPlayer, CourseThumbnail } from '../components/cards'
import { Accordion, Avatar, Badge, Button, LoadError, Rating, Skeleton } from '../components/ui'
import { formatDuration, formatPrice, timeAgo } from '../lib/localFormat'
import { discountPercent, withNext } from '../lib/utils'
import { cn } from '../lib/utils'
import { publicApi } from '../lib/api/auth'
import { ApiError } from '../lib/api/client'

const TYPE_ICON: Record<string, React.ReactNode> = {
  video: <PlayCircle className="h-4 w-4" />,
  article: <FileText className="h-4 w-4" />,
  pdf: <FileText className="h-4 w-4" />,
  audio: <PlayCircle className="h-4 w-4" />,
  quiz: <CheckCircle2 className="h-4 w-4" />,
  assignment: <ListVideo className="h-4 w-4" />,
  exam: <Award className="h-4 w-4" />,
  project: <CodeIcon />
}

function CodeIcon() {
  return <span className="text-xs font-bold" />
}

export default function CourseDetails({ embedded = false }: { embedded?: boolean } = {}) {
  const { slug } = useParams()
  const courseBase = embedded ? '/discover' : '/courses'
  const nav = useNavigate()
  const { t } = useTranslation()
  const { currentUser, enrollments, wishlist, toggleWishlist, enroll, toast, addToCart } = useApp()

  const normalizedSlug = slug?.trim() ?? ''
  const [category, setCategory] = useState<{ name: string }>()
  const [related, setRelated] = useState<AdminCourse[]>([])
  const [instructor, setInstructor] = useState<PublicInstructor>()
  const [course, setCourse] = useState<Course | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [enrolling, setEnrolling] = useState(false)
  const [tab, setTab] = useState('overview')

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadFailed(false)
    setInstructor(undefined)
    setRelated([])
    setCourse(null)
    const prefetched = (window as Window & { __hamaCoursePrefetch?: { slug: string; promise: Promise<{ course: unknown }> } }).__hamaCoursePrefetch
    const source = prefetched?.slug === normalizedSlug
      ? prefetched.promise
      : publicApi.getCourseFull(normalizedSlug)
    const instructorsPromise = publicApi.listInstructors()
    const coursesPromise = publicApi.listCourses()
    source.then(({ course: result }) => {
      if (!active) return
      const raw = result as AdminCourse & Pick<Course, 'sections' | 'faqs' | 'reviews'> & { objectives: string[]; requirements: string[] }
      setCourse({ ...raw, thumbnail: raw.thumbnail ?? '', objectives: raw.objectives.map((text,i) => ({ id: String(i), text })),
        requirements: raw.requirements.map((text,i) => ({ id: String(i), text })) })
      setCategory({ name: raw.categoryName ?? '' })
      instructorsPromise.then(r => {
        if (active) setInstructor(r.instructors.find(i => i.id === raw.instructorId))
      }).catch(() => {})
      coursesPromise.then(r => {
        if (active) setRelated(r.courses.filter(c => c.categoryId === raw.categoryId && c.id !== raw.id).slice(0,4))
      }).catch(() => {})
    }).catch(err => { if (active) setLoadFailed(!(err instanceof ApiError && err.status === 404)) })
      .finally(() => {
        if (!active) return
        setLoading(false)
        if (prefetched?.slug === normalizedSlug) delete (window as Window & { __hamaCoursePrefetch?: unknown }).__hamaCoursePrefetch
      })
    return () => { active = false }
  }, [normalizedSlug, attempt])

  if (loading) {
    return (
      <div className="container-page min-h-screen py-8 lg:py-12">
        <span className="sr-only" role="status">{t('course.loading')}</span>
        <div className="h-4 w-44 animate-pulse rounded bg-line/70" aria-hidden="true" />
        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_400px]" aria-hidden="true">
          <div className="space-y-4">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-10 w-4/5" />
            <Skeleton className="h-5 w-2/3" />
            <div className="flex gap-4 pt-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-28" /></div>
            <div className="flex items-center gap-3 pt-3"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-4 w-40" /></div>
          </div>
          <div className="card overflow-hidden">
            <Skeleton className="aspect-video w-full rounded-none" />
            <div className="space-y-3 p-5">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (loadFailed) {
    return <div className="container-page py-20"><LoadError onRetry={() => setAttempt((n) => n + 1)} /></div>
  }

  if (!course) {
    return (
      <div className="container-page py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{t('course.notFound')}</h1>
        <Button variant="primary" className="mt-4" onClick={() => nav(courseBase)}>{t('course.browseAll')}</Button>
      </div>
    )
  }

  const saved = wishlist.includes(course.id)
  const sections = course.sections ?? []
  const totalLessons = sections.reduce((a, s) => a + (s.lessons ?? []).length, 0)
  const enrolled = currentUser && enrollments.some((e) => e.userId === currentUser.id && e.courseId === course.id)
  const myEnrollment = currentUser ? enrollments.find((e) => e.userId === currentUser.id && e.courseId === course.id) : null
  const disc = discountPercent(course.price, course.discountPrice)
  const displayPrice = course.discountPrice ?? course.price

  const handleEnroll = async () => {
    if (enrolling) return
    const firstLessonId = sections[0]?.lessons?.[0]?.id || 'l1'
    if (!currentUser) { nav(withNext('/login', `${courseBase}/${course.slug}`)); return }
    if (enrolled) { nav(`/learning/${course.id}/${myEnrollment?.currentLessonId ?? firstLessonId}`); return }
    setEnrolling(true)
    try {
      if (displayPrice === 0) {
        if (!await enroll(course.id)) return
        toast(t('common.success'), t('course.enrolledBody', { title: course.title }))
        nav(`/learning/${course.id}/${firstLessonId}`)
      } else {
        if (!await addToCart(course.id)) return
        toast(t('course.addedToCart'), t('course.addedToCartBody'), 'info')
        nav('/checkout')
      }
    } finally {
      setEnrolling(false)
    }
  }

  const tabs = [
    { id: 'overview', label: t('course.overview') },
    { id: 'curriculum', label: t('course.curriculum', { count: totalLessons }) },
    { id: 'instructor', label: t('course.instructor') },
    { id: 'reviews', label: t('course.reviews', { count: course.reviewCount }) }
  ]

  return (
    <div>
      <section className="border-b border-line bg-surface">
        <div className="container-page py-8 lg:py-12">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <Link to={courseBase} className="hover:text-brand-700">{t('nav.courses')}</Link>
            <span>/</span>
            <span className="font-medium text-ink">{category?.name}</span>
          </div>
          <div className="mt-4 grid gap-8 lg:grid-cols-[1fr_400px]">
            <div className="min-w-0">
              <Badge color="brand" className="mb-3">{t(`cards.level_${course.level.toLowerCase()}`)} · {category?.name}</Badge>
              <h1 className="font-display text-3xl font-bold leading-tight text-ink lg:text-4xl">{course.title}</h1>
              <p className="mt-3 text-lg text-muted">{course.subtitle}</p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
                <Rating value={course.rating} count={course.reviewCount} />
                <span className="flex items-center gap-1.5"><Users className="h-4 w-4" />{t('course.students', { count: course.studentCount })}</span>
                <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" />{t('course.total', { count: formatDuration(course.duration) })}</span>
                <span className="flex items-center gap-1.5"><Globe className="h-4 w-4" />{course.language}</span>
                <span className="flex items-center gap-1.5">{t('course.updated', { date: new Date(course.lastUpdated).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) })}</span>
              </div>
              <div className="mt-5 flex items-center gap-3">
                <Avatar name={course.instructorName ?? instructor?.name ?? ''} size="md" />
                <div>
                  <p className="text-sm font-semibold text-ink">{t('course.taughtBy', { name: course.instructorName ?? instructor?.name ?? '' })}</p>
                  <p className="text-xs text-muted">{instructor?.title}</p>
                </div>
              </div>
            </div>

            <div className="min-w-0 lg:order-last">
              <div className="card overflow-hidden shadow-panel lg:sticky lg:top-24">
                <div className="relative aspect-video bg-brand-900">
                  {course.previewVideo ? (
                    <CoursePreviewPlayer src={course.previewVideo} poster={course.thumbnail} className="h-full w-full object-cover" />
                  ) : (
                    <CourseThumbnail src={course.thumbnail} eager />
                  )}
                </div>
                <div className="p-5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    {displayPrice === 0 ? (
                      <span className="text-3xl font-bold text-success">{t('course.free')}</span>
                    ) : (
                      <>
                        <span className="text-3xl font-bold text-ink">{formatPrice(displayPrice)}</span>
                        {course.discountPrice && <span className="text-lg text-muted line-through">{formatPrice(course.price)}</span>}
                        {disc > 0 && <Badge color="danger">{t('course.off', { pct: disc })}</Badge>}
                      </>
                    )}
                  </div>
                  <div className="mt-5 space-y-2.5">
                    <Button variant="primary" className="w-full py-3" disabled={enrolling} onClick={handleEnroll}>
                      {enrolled ? t('course.continueLearning') : course.price === 0 || displayPrice === 0 ? t('course.enrollFree') : t('course.addToCart')}
                    </Button>
                    <Button variant="outline" className="w-full" onClick={async () => { if (await toggleWishlist(course.id)) toast(saved ? t('course.removedFromWishlist') : t('course.savedToWishlist'), course.title) }}>
                      <Heart className={cn('h-4 w-4', saved && 'fill-danger text-danger')} /> {saved ? t('course.inWishlist') : t('course.addToWishlist')}
                    </Button>
                  </div>
                  <div className="mt-5 space-y-2 border-t border-line pt-4 text-sm text-muted">
                    <p className="flex items-center gap-2"><ListVideo className="h-4 w-4" /> {t('course.lessonsAcross', { count: totalLessons, sections: sections.length })}</p>
                    <p className="flex items-center gap-2"><Clock className="h-4 w-4" /> {t('course.onDemand', { count: formatDuration(course.duration ?? 0) })}</p>
                    <p className="flex items-center gap-2"><Award className="h-4 w-4" /> {course.hasCertificate ? t('course.certificate') : t('course.noCertificate')}</p>
                    <p className="flex items-center gap-2"><BookOpen className="h-4 w-4" /> {t('course.lifetimeAccess')}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-page py-10">
        <div className="grid gap-10 lg:grid-cols-[1fr_360px]">
          <div className="min-w-0">
            <div className="overflow-x-auto border-b border-line scrollbar-none">
              <div className="flex gap-1">
                {tabs.map((t) => (
                  <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={cn('whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium', tab === t.id ? 'border-brand-500 text-brand-700' : 'border-transparent text-muted hover:text-ink')}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-8">
              {tab === 'overview' && (
                <div className="space-y-10">
                  <div>
                    <h2 className="mb-4 text-xl font-semibold text-ink">{t('course.whatLearn')}</h2>
                    <ul className="grid gap-3 sm:grid-cols-2">
                      {(course.objectives ?? []).map((o) => (
                        <li key={o.id} className="flex items-start gap-2.5 text-sm text-ink">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {o.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h2 className="mb-3 text-xl font-semibold text-ink">{t('course.description')}</h2>
                    <div className="prose-plain text-muted">
                      <p>{course.longDescription}</p>
                    </div>
                  </div>
                  <div>
                    <h2 className="mb-4 text-xl font-semibold text-ink">{t('course.requirements')}</h2>
                    <ul className="space-y-2">
                      {(course.requirements ?? []).map((r) => (
                        <li key={r.id} className="flex items-start gap-2.5 text-sm text-ink">
                          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" /> {r.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h2 className="mb-4 text-xl font-semibold text-ink">{t('course.faq')}</h2>
                    <div className="space-y-3">
                      {(course.faqs ?? []).map((f, i) => (
                        <Accordion key={i} title={f.q}>
                          <p className="text-sm text-muted">{f.a}</p>
                        </Accordion>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'curriculum' && (
                <div>
                  <p className="mb-6 text-sm text-muted">
                    {t('course.sectionsLessons', { sections: sections.length, count: totalLessons, duration: formatDuration(course.duration ?? 0) })}
                  </p>
                  <div className="card divide-y divide-line px-6">
                    {sections.map((s, i) => (
                      <Accordion key={s.id} title={<span>{i + 1}. {s.title}</span>} defaultOpen={i === 0} right={<span className="shrink-0 text-xs text-muted">{t('course.lessonsCount', { count: (s.lessons ?? []).length })}</span>}>
                        <ul className="divide-y divide-line">
                          {(s.lessons ?? []).map((l) => (
                            <li key={l.id} className="flex items-center gap-3 py-2.5">
                              <span className="text-brand-500">{TYPE_ICON[l.type]}</span>
                              <button className="flex-1 text-left text-sm text-ink hover:text-brand-700" onClick={() => enrolled ? nav(`/learning/${course.id}/${l.id}`) : toast(t('course.enrollToStart'), t('course.enrollToStartBody'), 'info')}>{l.title}</button>
                              <span className="text-xs text-muted">{formatDuration(l.duration)}</span>
                            </li>
                          ))}
                        </ul>
                      </Accordion>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'instructor' && (
                <div className="card p-6">
                  <div className="flex flex-col gap-5 sm:flex-row">
                    <Avatar name={course.instructorName ?? instructor?.name ?? ''} size="xl" />
                    <div className="flex-1">
                      <h2 className="font-display text-xl font-semibold text-ink">{course.instructorName ?? instructor?.name ?? ''}</h2>
                      <p className="text-sm text-muted">{instructor?.title}</p>
                      <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted">
                        <Rating value={instructor?.rating ?? 0} />
                        <span>{t('course.students', { count: course.studentCount })}</span>
                        <span>{t('course.reviewsCount', { count: course.reviewCount })}</span>
                      </div>
                    </div>
                    <Button variant="outline" onClick={() => currentUser ? nav(`/messages?peer=${course.instructorId}`) : nav(withNext('/login', `/messages?peer=${course.instructorId}`))}>{t('course.message')}</Button>
                  </div>
                  <p className="mt-5 text-sm leading-relaxed text-muted">{instructor?.bio}</p>
                </div>
              )}

              {tab === 'reviews' && (
                <div>
                  <div className="mb-6 flex items-center gap-6">
                    <div className="text-center">
                      <p className="font-display text-5xl font-bold text-ink">{course.rating.toFixed(1)}</p>
                      <Rating value={course.rating} size="xs" className="mt-1 justify-center" />
                    </div>
                    <div className="flex-1">
                      <div className="space-y-1.5 text-xs text-muted">
                        {[5, 4, 3, 2, 1].map((s) => {
                          const pct = course.reviews.length ? Math.round(100 * course.reviews.filter(r => r.rating === s).length / course.reviews.length) : 0
                          return (
                            <div key={s} className="flex items-center gap-2">
                              <span className="w-4">{s}★</span>
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-line"><div className="h-full bg-[#B7791F]" style={{ width: `${pct}%` }} /></div>
                              <span className="w-8 text-right">{pct}%</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    {course.reviews.map((r) => (
                      <div key={r.id} className="card p-5">
                        <div className="flex items-center gap-3">
                          <Avatar name={r.userName} size="sm" />
                          <div>
                            <p className="text-sm font-semibold text-ink">{r.userName}</p>
                            <div className="flex items-center gap-2"><Rating value={r.rating} size="xs" /><span className="text-xs text-muted">{timeAgo(r.date)}</span></div>
                          </div>
                        </div>
                        <p className="mt-3 text-sm leading-relaxed text-muted">{r.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          </div>

          <div className="hidden lg:block">
            <div className="sticky top-24 space-y-6">
              <div className="card p-5">
                <h2 className="mb-3 font-semibold text-ink">{t('course.thisCourseIncludes')}</h2>
                <ul className="space-y-2.5 text-sm text-muted">
                  <li className="flex items-center gap-2.5"><ListVideo className="h-4 w-4 text-brand-500" /> {t('course.lessonsOnDemand', { count: totalLessons })}</li>
                  <li className="flex items-center gap-2.5"><Award className="h-4 w-4 text-brand-500" /> {course.hasCertificate ? t('course.certificate') : t('course.noCertificate')}</li>
                  <li className="flex items-center gap-2.5"><MessageSquare className="h-4 w-4 text-brand-500" /> {t('course.discussionCommunity')}</li>
                  <li className="flex items-center gap-2.5"><Users className="h-4 w-4 text-brand-500" /> {t('course.qaSupport')}</li>
                  <li className="flex items-center gap-2.5"><Globe className="h-4 w-4 text-brand-500" /> {course.language}</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {related.length > 0 && (
        <section className="border-t border-line bg-surface py-12">
          <div className="container-page">
            <h2 className="mb-6 text-xl font-semibold text-ink">{t('course.moreIn', { name: category?.name })}</h2>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((c) => <CourseCard key={c.id} course={c} courseBase={courseBase} />)}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
