import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { BarChart3, BookOpen, Clock, Heart, PlayCircle, Users } from 'lucide-react'
import type { Course, User } from '../lib/types'
import type { AdminCourse, PublicInstructor } from '../lib/api/auth'
import { formatDuration, formatPrice } from '../lib/localFormat'
import { discountPercent } from '../lib/utils'
import { useApp } from '../lib/store'
import { Avatar, Badge, Modal, Rating } from './ui'
import { parseVideoUrl } from '../lib/videoUrl.ts'
import { cn } from '../lib/utils'


export function CoursePreviewPlayer({ src, poster, className, autoPlay }: { src?: string; poster?: string; className?: string; autoPlay?: boolean }) {
  const video = parseVideoUrl(src)
  if (!video) return null
  if (video.kind === 'embed') {
    return <iframe src={video.url} title="Course preview" allow="encrypted-media; fullscreen; picture-in-picture" allowFullScreen className={cn('h-full w-full border-0', className)} />
  }
  return <video controls autoPlay={autoPlay} playsInline preload="metadata" poster={poster} src={video.url} className={cn('h-full w-full bg-black object-cover', className)} />
}

export function CourseThumbnail({ src, className, eager }: { src?: string | null; className?: string; eager?: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string>()
  if (!src || failedSrc === src) {
    return <div aria-hidden className="flex h-full w-full items-center justify-center bg-brand-900 text-brand-200"><BookOpen className="h-10 w-10" /></div>
  }
  return <img src={src} alt="" onError={() => setFailedSrc(src)} className={cn('h-full w-full object-cover', className)} loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : undefined} />
}

export function CourseCard({ course, large, compact, courseBase = '/courses', priority = false }: { course: Course | AdminCourse; large?: boolean; compact?: boolean; courseBase?: string; priority?: boolean }) {
  const { t } = useTranslation()
  const { currentUser, wishlist, toggleWishlist, toast } = useApp()
  const saved = wishlist.includes(course.id)
  const disc = discountPercent(course.price, course.discountPrice)
  const [previewOpen, setPreviewOpen] = useState(false)
  const previewVideo = 'previewVideo' in course ? course.previewVideo : undefined

  const toggle = async () => {
    if (!currentUser) { toast(t('cards.signInRequired'), t('cards.signInRequiredBody'), 'error'); return }
    if (!await toggleWishlist(course.id)) return
    toast(saved ? t('cards.removedFromWishlist') : t('cards.savedToWishlist'), course.title)
  }

  const sectionsCount = 'sections' in course ? course.sections.length : 0
  const studentCount = course.studentCount ?? 0
  const duration = course.duration ?? 0
  const rating = course.rating ?? 0
  const reviewCount = course.reviewCount ?? 0
  const price = course.price ?? 0
  const Heading = large ? 'h2' : 'h3'

  return (
    <>
    <article className="group card relative flex h-full min-w-0 flex-col overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-lift focus-within:ring-2 focus-within:ring-brand-500">
      <div className="relative aspect-[16/9] overflow-hidden bg-brand-900">
        <CourseThumbnail src={course.thumbnail} eager={priority} className="transition-transform duration-300 group-hover:scale-105" />
        {previewVideo && (
          <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setPreviewOpen(true) }}
            aria-label={t('course.preview')} className="absolute inset-0 z-[5] flex items-center justify-center bg-black/10 transition-colors hover:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface/95 text-brand-700 shadow-card"><PlayCircle className="h-7 w-7" /></span>
          </button>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-label={saved ? t('cards.removeFromWishlist') : t('cards.addToWishlist')}
          className={cn('absolute right-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-surface/95 shadow-card transition-colors', saved ? 'text-danger' : 'text-muted hover:text-ink')}
        >
          <Heart className={cn('h-4 w-4', saved && 'fill-danger')} />
        </button>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-wrap gap-1.5">
          {course.level && <Badge color="ink">{t(`cards.level_${course.level.toLowerCase()}`)}</Badge>}
          {course.hasCertificate && <Badge color="brand">{t('cards.certificate')}</Badge>}
        </div>
      </div>

      <div className={cn('flex flex-1 flex-col gap-2 p-4', large && 'p-5')}>
        <p className="break-words text-xs font-semibold uppercase tracking-wide text-brand-700">{'categoryName' in course && course.categoryName || t('cards.course')}</p>
        <Heading className={cn('line-clamp-2 break-words font-semibold leading-snug text-ink', large ? 'text-lg' : 'text-[15px]')}><Link to={`${courseBase}/${course.slug}`} className="after:absolute after:inset-0 after:content-['']">{course.title}</Link></Heading>
        <p className="line-clamp-1 text-xs text-muted">{course.subtitle}</p>

        <div className="flex items-center gap-1.5 text-xs">
          <Rating value={rating} size="xs" count={reviewCount} />
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs text-muted">
          <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{studentCount.toLocaleString()}</span>
          <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{formatDuration(duration)}</span>
          {!compact && sectionsCount > 0 && <span className="flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" />{t('cards.sections', { count: sectionsCount })}</span>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1">
          <div className="flex flex-wrap items-baseline gap-2">
            {(course.discountPrice ?? price) === 0 ? (
              <span className="text-base font-bold text-success">{t('cards.free')}</span>
            ) : (
              <>
                <span className="text-base font-bold text-ink">{formatPrice(course.discountPrice ?? price)}</span>
                {course.discountPrice && <span className="text-xs text-muted line-through">{formatPrice(price)}</span>}
                {disc > 0 && <Badge color="danger">{t('cards.off', { pct: disc })}</Badge>}
              </>
            )}
          </div>
          {!compact && <span aria-hidden className="text-sm font-medium text-brand-700">{t('cards.view')}</span>}
        </div>
      </div>
    </article>
    {previewVideo && (
      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title={t('course.preview')}>
        <CoursePreviewPlayer src={previewVideo} poster={course.thumbnail} className="aspect-video rounded-card" autoPlay />
      </Modal>
    )}
    </>
  )
}

export function InstructorCard({ instructor }: { instructor: User | PublicInstructor }) {
  const { t } = useTranslation()
  const courses = instructor.courseCount ?? 0
  return (
    <Link to={`/instructors/${instructor.id}`} className="card flex h-full min-w-0 flex-col items-center gap-3 p-6 text-center transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
      <div aria-hidden><Avatar name={instructor.name} src={instructor.avatar} size="xl" /></div>
      <div className="w-full min-w-0 break-words">
        <h2 className="font-display text-lg font-semibold text-ink">{instructor.name}</h2>
        {instructor.title && <p className="mt-0.5 text-sm text-muted">{instructor.title}</p>}
      </div>
      {!!instructor.rating && <Rating value={instructor.rating} size="xs" />}
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{t('cards.students', { count: instructor.studentCount ?? 0 })}</span>
        <span className="flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" />{t('cards.coursesCount', { count: courses })}</span>
      </div>
      <span className="mt-auto pt-1 text-sm font-medium text-brand-700">{t('cards.viewProfile')}</span>
    </Link>
  )
}

export function PathIcon({ icon, className }: { icon: string; className?: string }) {
  const map: Record<string, React.ReactNode> = {
    Shield: <BarChart3 className={className} />,
    Code2: <BarChart3 className={className} />,
    BarChart3: <BarChart3 className={className} />,
    Cloud: <BarChart3 className={className} />,
    TrendingUp: <BarChart3 className={className} />
  }
  return <>{map[icon] ?? <BarChart3 className={className} />}</>
}
