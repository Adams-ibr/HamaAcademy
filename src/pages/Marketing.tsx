import { useNavigate, useParams } from 'react-router'
import {
  ArrowRight, BookOpen, CheckCircle2, Clock, Compass, GraduationCap, HelpCircle,
  LifeBuoy, Mail, MessageSquare, Search, ShieldCheck, Sparkles, Star, Users
} from 'lucide-react'
import { useState } from 'react'
import { getFaqs } from '../lib/faqs'
import { useLearning, type Editorial } from '../lib/api/learning'
import type { PublicInstructor, AdminCourseListResult } from '../lib/api/auth'
import { useTranslation } from 'react-i18next'
import { CourseCard, InstructorCard } from '../components/cards'
import { Accordion, Avatar, Badge, Button, EmptyState, Input, LoadError, Loading, Rating } from '../components/ui'
import { formatPrice } from '../lib/localFormat'
import { cn } from '../lib/utils'
import { Reveal } from '../lib/motion'

export function Pricing() {
  const { data, error, request } = useLearning<Editorial>('editorial')
  const PLANS = data?.plans ?? []
  const nav = useNavigate()
  const { t } = useTranslation()
  return (
    <div>
      <section className="border-b border-line bg-surface py-16 text-center">
        <div className="container-page max-w-2xl">
          <Reveal>
            <Badge color="brand" className="mb-4"><Sparkles className="h-3.5 w-3.5" /> {t('mktg.simpleFlexible')}</Badge>
            <h1 className="font-display text-4xl font-bold text-ink">{t('mktg.investFuture')}</h1>
            <p className="mt-4 text-lg text-muted">{t('mktg.pricingDesc')}</p>
          </Reveal>
        </div>
      </section>
      <section className="container-page py-16">
        <div className="grid gap-5 lg:grid-cols-3">
          {!PLANS.length && (error ? <LoadError className="col-span-full" message={error} onRetry={() => void request()} /> : data ? (
            <div className="col-span-full">
              <EmptyState
                icon={<Compass className="h-5 w-5" />}
                title={t('mktg.noPlans')}
                message={t('mktg.noPlansBody')}
                action={<Button variant="primary" onClick={() => nav('/courses')}>{t('landing.exploreCourses')}</Button>}
              />
            </div>
          ) : <Loading />)}
          {PLANS.map((p, i) => (
            <Reveal key={p.id} delay={Math.min(i * 0.08, 0.24)}>
              <div className={cn('card relative flex h-full flex-col p-7 transition-all duration-300 hover:-translate-y-1 hover:shadow-lift', p.highlight && 'border-brand-500 ring-1 ring-brand-500')}>
              {p.highlight && <Badge color="brand" className="absolute -top-3 left-1/2 -translate-x-1/2">{t('mktg.mostPopular')}</Badge>}
              <h2 className="font-display text-xl font-semibold text-ink">{p.name}</h2>
              <p className="mt-1 text-sm text-muted">{p.description}</p>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-4xl font-bold text-ink">{p.price === 0 ? t('mktg.free') : formatPrice(p.price)}</span>
                {p.price > 0 && <span className="text-sm text-muted">/{p.period}</span>}
              </div>
              <ul className="mt-6 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm text-ink"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {f}</li>
                ))}
              </ul>
              <Button variant={p.highlight ? 'primary' : 'outline'} className="mt-7 w-full" onClick={() => nav('/register')}>
                {p.name === 'Business' ? t('mktg.contactSales') : p.price === 0 ? t('mktg.startFree') : t('mktg.getPremium')}
              </Button>
            </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-8 text-center text-sm text-muted">{t('mktg.pricesNote')}</p>
      </section>
    </div>
  )
}

export function About() {
  const nav = useNavigate()
  const { data, error, request } = useLearning<{ instructors: PublicInstructor[] }>('instructors')
  const INSTRUCTORS = data?.instructors ?? []
  const { t } = useTranslation()
  return (
    <div>
      <section className="border-b border-line bg-surface py-16">
        <div className="container-page max-w-3xl text-center">
          <Reveal>
            <Badge color="brand" className="mb-4">{t('mktg.aboutBadge')}</Badge>
            <h1 className="font-display text-4xl font-bold text-ink">{t('mktg.missionTitle')}</h1>
            <p className="mt-5 text-lg leading-relaxed text-muted">
              {t('mktg.missionBody')}
            </p>
          </Reveal>
        </div>
      </section>
      <section className="container-page grid gap-6 py-16 lg:grid-cols-3">
        {[
          { icon: <Compass className="h-6 w-6" />, title: t('mktg.ourVision'), text: t('mktg.ourVisionText') },
          { icon: <Sparkles className="h-6 w-6" />, title: t('mktg.whatWeBelieve'), text: t('mktg.whatWeBelieveText') },
          { icon: <Users className="h-6 w-6" />, title: t('mktg.whoWeAre'), text: t('mktg.whoWeAreText') }
        ].map((c, i) => (
          <Reveal key={c.title} delay={Math.min(i * 0.08, 0.24)}>
            <div className="card h-full p-7 transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
              <div className="mb-4 inline-flex rounded-card bg-brand-50 p-3 text-brand-700">{c.icon}</div>
              <h2 className="font-display text-lg font-semibold text-ink">{c.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">{c.text}</p>
            </div>
          </Reveal>
        ))}
      </section>
      <section className="border-y border-line bg-surface py-16">
        <div className="container-page">
          <Reveal>
            <h2 className="mb-10 text-center font-display text-2xl font-semibold text-ink">{t('mktg.teamTitle')}</h2>
          </Reveal>
          {error ? (
            <LoadError message={t('common.loadFailed')} onRetry={request} />
          ) : !data ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => <div key={i} className="card h-40 animate-pulse bg-paper" />)}
            </div>
          ) : INSTRUCTORS.length === 0 ? (
            <EmptyState icon={<Users className="h-6 w-6" />} title={t('mktg.noInstructors')} message={t('mktg.noInstructorsBody')} />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {INSTRUCTORS.slice(0, 4).map((i, idx) => (
                <Reveal key={i.id} delay={Math.min(idx * 0.07, 0.28)}>
                  <div className="card flex flex-col items-center p-6 text-center transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
                    <Avatar name={i.name} size="lg" />
                    <p className="mt-3 font-semibold text-ink">{i.name}</p>
                    <p className="text-sm text-muted">{i.title}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          )}
        </div>
      </section>
      <section className="container-page py-8 text-center">
        <Button variant="outline" onClick={() => nav('/instructors')}>{t('mktg.allInstructors')}</Button>
      </section>
    </div>
  )
}

export function Instructors() {
  const { data, error, request } = useLearning<{ instructors: PublicInstructor[] }>('instructors')
  const INSTRUCTORS = data?.instructors ?? []
  const { t } = useTranslation()
  return (
    <div>
      <section className="border-b border-line bg-surface py-14 text-center">
        <div className="container-page max-w-2xl">
          <Reveal>
            <Badge color="brand" className="mb-4"><Users className="h-3.5 w-3.5" /> {t('mktg.meetInstructors')}</Badge>
            <h1 className="font-display text-4xl font-bold text-ink">{t('mktg.learnFromPros')}</h1>
            <p className="mt-4 text-lg text-muted">{t('mktg.instructorsDesc')}</p>
          </Reveal>
        </div>
      </section>
      <section className="container-page py-14">
        {!INSTRUCTORS.length ? (
          error ? <LoadError message={error} onRetry={() => void request()} /> :
            data ? <EmptyState icon={<Users className="h-5 w-5" />} title={t('mktg.noInstructors')} message={t('mktg.noInstructorsBody')} /> : <Loading />
        ) : <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {INSTRUCTORS.map((i, idx) => (
            <Reveal key={i.id} delay={Math.min(idx * 0.06, 0.3)}>
              <InstructorCard instructor={i} />
            </Reveal>
          ))}
        </div>}
      </section>
    </div>
  )
}

export function InstructorProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const { t } = useTranslation()
  const { data, error, request } = useLearning<{ instructors: PublicInstructor[] }>('instructors')
  const catalogue = useLearning<AdminCourseListResult>(`courses?instructor=${encodeURIComponent(id ?? '')}`)
  if (!data) return <div className="container-page py-12">{error ? <LoadError message={error} onRetry={() => void request()} /> : <Loading />}</div>
  const instructor = data.instructors.find((i) => i.id === id)
  if (!instructor) {
    return (
      <div className="container-page py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{t('mktg.instructorNotFound')}</h1>
        <Button variant="primary" className="mt-4" onClick={() => nav('/instructors')}>{t('mktg.allInstructors')}</Button>
      </div>
    )
  }
  const courses = catalogue.data?.courses ?? []
  return (
    <div>
      <section className="border-b border-line bg-surface">
        <div className="container-page py-12">
          <Reveal>
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              <Avatar name={instructor.name} src={instructor.avatar} size="xl" />
              <div className="min-w-0 flex-1 break-words text-center sm:text-left">
                <h1 className="font-display text-2xl font-bold text-ink">{instructor.name}</h1>
                <p className="text-muted">{instructor.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">{instructor.headline}</p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-sm text-muted sm:justify-start">
                  {instructor.rating > 0 && <Rating value={instructor.rating} />}
                  <span className="flex items-center gap-1.5"><Users className="h-4 w-4" /> {t('mktg.students', { count: instructor.studentCount ?? 0 })}</span>
                  <span className="flex items-center gap-1.5"><BookOpen className="h-4 w-4" /> {t('mktg.coursesCount', { count: courses.length })}</span>
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button variant="primary" onClick={() => nav(`/messages?peer=${instructor.id}`)}><MessageSquare className="h-4 w-4" /> {t('mktg.message')}</Button>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      <section className="container-page py-12">
        <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
          <div>
            <h2 className="mb-5 text-xl font-semibold text-ink">{t('mktg.coursesBy', { name: instructor.name })}</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              {courses.map((c, i) => (
                <Reveal key={c.id} delay={Math.min(i * 0.07, 0.21)}>
                  <CourseCard course={c} />
                </Reveal>
              ))}
            </div>
          </div>
          <div className="space-y-6">
            <div className="card p-6">
              <h3 className="mb-3 font-semibold text-ink">{t('mktg.about')}</h3>
              <p className="text-sm leading-relaxed text-muted">{instructor.bio}</p>
            </div>
            <div className="card p-6">
              <h3 className="mb-3 font-semibold text-ink">{t('mktg.expertise')}</h3>
              <div className="flex flex-wrap gap-2">
                {(instructor.skills ?? []).map((s) => <Badge key={s} color="brand">{s}</Badge>)}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

export function Blog() {
  const { data, error, request } = useLearning<Editorial>('editorial')
  const BLOG_POSTS = data?.posts ?? []
  const nav = useNavigate()
  const { t } = useTranslation()
  const [cat, setCat] = useState('all')
  const cats = ['all', ...Array.from(new Set(BLOG_POSTS.map((b) => b.category)))]
  const list = BLOG_POSTS.filter((b) => cat === 'all' || b.category === cat)
  return (
    <div>
      <section className="border-b border-line bg-surface py-14 text-center">
        <div className="container-page max-w-2xl">
          <Reveal>
            <Badge color="brand" className="mb-4"><BookOpen className="h-3.5 w-3.5" /> {t('mktg.resources')}</Badge>
            <h1 className="font-display text-4xl font-bold text-ink">{t('mktg.blogTitle')}</h1>
            <p className="mt-4 text-lg text-muted">{t('mktg.blogDesc')}</p>
          </Reveal>
        </div>
      </section>
      <section className="container-page py-12">
        <div className="mb-8 flex gap-2 overflow-x-auto scrollbar-none">
          {cats.map((c) => (
            <button key={c} onClick={() => setCat(c)} className={cn('chip shrink-0 capitalize', cat === c && 'border-brand-500 bg-brand-50 text-brand-700')}>{c}</button>
          ))}
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-2">
          {!list.length && (error ? <LoadError className="col-span-full" message={error} onRetry={() => void request()} /> : data ? (
            <div className="col-span-full">
              <EmptyState icon={<BookOpen className="h-5 w-5" />} title={t('mktg.noPosts')} message={t('mktg.noPostsBody')} />
            </div>
          ) : <Loading />)}
          {list.map((p, i) => (
            <Reveal key={p.id} delay={Math.min(i * 0.06, 0.24)}>
              <button onClick={() => nav(`/blog/${p.slug}`)} className="card group flex h-full w-full flex-col overflow-hidden text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
                <div className="relative aspect-[16/7] bg-brand-900">
                  <img src={p.thumbnail} alt={p.title} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  <Badge color="ink" className="absolute bottom-3 left-3">{p.category}</Badge>
                </div>
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <h2 className="line-clamp-2 font-display text-lg font-semibold text-ink group-hover:text-brand-700">{p.title}</h2>
                  <p className="line-clamp-2 text-sm text-muted">{p.excerpt}</p>
                  <div className="mt-auto flex items-center gap-3 border-t border-line pt-4 text-xs text-muted">
                    <Avatar name={p.author} size="xs" />
                    <span className="font-medium text-ink">{p.author}</span>
                    <span>·</span>
                    <span>{new Date(p.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                    <span className="ml-auto flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {t('mktg.minRead', { count: p.readTime })}</span>
                  </div>
                </div>
              </button>
            </Reveal>
          ))}
        </div>
      </section>
    </div>
  )
}

export function BlogPost() {
  const { slug } = useParams()
  const { data, error, request } = useLearning<Editorial>('editorial')
  const post = data?.posts.find((p) => p.slug === slug)
  const nav = useNavigate()
  const { t } = useTranslation()
  if (!data) return <div className="container-page py-12">{error ? <LoadError message={error} onRetry={() => void request()} /> : <Loading />}</div>
  if (!post) {
    return (
      <div className="container-page py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{t('mktg.articleNotFound')}</h1>
        <Button variant="primary" className="mt-4" onClick={() => nav('/blog')}>{t('mktg.backToBlog')}</Button>
      </div>
    )
  }
  return (
    <div>
      <section className="border-b border-line bg-surface py-12">
        <div className="container-page max-w-3xl">
          <Reveal>
            <button onClick={() => nav('/blog')} className="text-sm text-muted hover:text-brand-700">{t('mktg.backToBlogShort')}</button>
            <Badge color="brand" className="mt-4">{post.category}</Badge>
            <h1 className="mt-4 font-display text-3xl font-bold leading-tight text-ink">{post.title}</h1>
            <p className="mt-3 text-lg text-muted">{post.excerpt}</p>
            <div className="mt-6 flex items-center gap-3 border-t border-line pt-5">
              <Avatar name={post.author} size="md" />
              <div>
                <p className="text-sm font-semibold text-ink">{post.author}</p>
                <p className="text-xs text-muted">{post.authorTitle} · {t('mktg.minRead', { count: post.readTime })} · {new Date(post.date).toLocaleDateString()}</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      <article className="container-page max-w-3xl py-10">
        <img src={post.thumbnail} alt={post.title} className="aspect-[16/7] w-full rounded-card object-cover" />
        <div className="mt-8 space-y-5 text-base leading-relaxed text-muted">
          {post.content.map((p, i) => <p key={i}>{p}</p>)}
        </div>
      </article>
    </div>
  )
}

export function Support() {
  const nav = useNavigate()
  const [query, setQuery] = useState('')
  const { data } = useLearning<{ settings: { supportEmail: string } }>('settings')
  const address = data?.settings.supportEmail || 'info@hamaacademy.com'
  const { t } = useTranslation()
  const faqs = getFaqs(t)
  const matchingFaqs = faqs.filter(f => `${f.q} ${f.a}`.toLowerCase().includes(query.toLowerCase()))
  const topics = ['courseHelp', 'billing', 'certificates', 'technicalIssue', 'other']
  const [form, setForm] = useState({ name: '', email: '', topic: 'courseHelp', message: '' })
  return (
    <div>
      <section className="border-b border-line bg-surface py-14 text-center">
        <div className="container-page max-w-2xl">
          <Reveal>
            <Badge color="brand" className="mb-4"><LifeBuoy className="h-3.5 w-3.5" /> {t('mktg.supportCenter')}</Badge>
            <h1 className="font-display text-4xl font-bold text-ink">{t('mktg.howCanWeHelp')}</h1>
            <div className="relative mx-auto mt-6 max-w-lg">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input id="help-search" type="search" aria-label={t('mktg.searchHelp')} value={query} onChange={e => setQuery(e.target.value)} placeholder={t('mktg.searchHelp')} className="input-base py-3 pl-10" />
            </div>
          </Reveal>
        </div>
      </section>
      <section className="container-page grid gap-8 py-14 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Reveal>
            <h2 className="mb-5 text-xl font-semibold text-ink">{t('mktg.faq')}</h2>
          </Reveal>
          <div className="card px-6">
            {matchingFaqs.length === 0 ? (
              <div className="px-2 py-10 text-center">
                <p className="text-sm text-muted">{t('faqItems.noMatches')}</p>
                <a href={`mailto:${address}`} className="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline">{t('mktg.contactSupport')}</a>
              </div>
            ) : matchingFaqs.map((f, i) => (
              <Accordion key={i} title={f.q} defaultOpen={i === 0}>
                <p className="text-sm text-muted">{f.a}</p>
              </Accordion>
            ))}
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {[[t('mktg.contactSupport'), <Mail key="m" className="h-5 w-5" />], [t('mktg.communityHelp'), <MessageSquare key="c" className="h-5 w-5" />], [t('mktg.knowledgeBase'), <HelpCircle key="k" className="h-5 w-5" />], [t('mktg.verifyCertificate'), <ShieldCheck key="v" className="h-5 w-5" />]].map(([label, icon], i) => (
              <Reveal key={label as string} delay={Math.min(i * 0.06, 0.18)}>
                <button onClick={() => {
                  if (i === 1 || i === 3) nav(i === 1 ? '/community' : '/verify-certificate')
                  else document.getElementById(i === 0 ? 'contact-name' : 'help-search')?.focus()
                }} className="card flex w-full items-center gap-3 p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
                  <div className="rounded-card bg-brand-50 p-2.5 text-brand-700">{icon as React.ReactNode}</div>
                  <div>
                    <p className="font-semibold text-ink">{label}</p>
                    <p className="text-xs text-muted">{t('mktg.respond24')}</p>
                  </div>
                </button>
              </Reveal>
            ))}
          </div>
        </div>
        <div>
          <div className="card p-6 lg:sticky lg:top-24">
            <h2 className="mb-1 font-semibold text-ink">{t('mktg.contactSupport')}</h2>
            <p className="mb-4 text-sm text-muted">{address}</p>
            <form className="space-y-3" onSubmit={(e) => {
              e.preventDefault()
              const body = `${form.message}\n\n${form.name}\n${form.email}`
              window.location.href = `mailto:${address}?subject=${encodeURIComponent(t(`mktg.${form.topic}`))}&body=${encodeURIComponent(body)}`
            }}>
              <Input id="contact-name" label={t('mktg.yourName')} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder={t('auth.register.namePlaceholder')} />
              <Input label={t('mktg.emailAddress')} autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required type="email" placeholder={t('common.emailPlaceholder')} />
              <div>
                <label htmlFor="contact-topic" className="label-base">{t('mktg.contactTopic')}</label>
                <select id="contact-topic" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} className="input-base">
                  {topics.map(topic => <option key={topic} value={topic}>{t(`mktg.${topic}`)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="contact-message" className="label-base">{t('mktg.howCanWeHelpShort')}</label>
                <textarea id="contact-message" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required rows={4} className="input-base" />
              </div>
              <Button variant="primary" type="submit" className="w-full">{t('mktg.openEmailApp')}</Button>
            </form>
          </div>
        </div>
      </section>
    </div>
  )
}
