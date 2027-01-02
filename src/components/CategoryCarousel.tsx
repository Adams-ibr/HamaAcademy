import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowRight, BookOpen, ChevronRight } from 'lucide-react'
import type { AdminCategory } from '../lib/api/auth'
import { categoryImage } from '../lib/categoryImages'
import { CategoryIcon } from './CategoryIcon'
import { LoadError, Skeleton } from './ui'
import { cn } from '../lib/utils'

function shortestOffset(index: number, active: number, count: number) {
  let offset = index - active
  if (offset > count / 2) offset -= count
  if (offset < -count / 2) offset += count
  return offset
}

export function CategoryCarousel({ categories, loading, failed, onRetry }: {
  categories: AdminCategory[]
  loading: boolean
  failed?: boolean
  onRetry?: () => void
}) {
  const { t } = useTranslation()
  const [active, setActive] = useState(0)
  const [paused, setPaused] = useState(false)
  const dragStart = useRef<number | null>(null)
  const dragged = useRef(false)
  const count = categories.length

  useEffect(() => {
    if (active >= count) setActive(count ? 0 : 0)
  }, [active, count])

  useEffect(() => {
    if (loading || failed || count < 2 || paused) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => setActive((index) => (index + 1) % count), 5000)
    return () => window.clearInterval(timer)
  }, [count, failed, loading, paused])

  if (loading) {
    return (
      <div className="relative mx-auto mt-10 h-[380px] max-w-5xl sm:h-[420px] lg:h-[460px]">
        <div className="absolute left-1/2 top-1/2 w-[72%] max-w-[520px] -translate-x-1/2 -translate-y-1/2 sm:w-[58%]">
          <div className="card overflow-hidden">
            <Skeleton className="aspect-[16/10] w-full rounded-none" />
            <div className="space-y-3 p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-7 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (failed) return <LoadError className="mt-10" onRetry={onRetry ?? (() => {})} />
  if (!count) return null

  const current = categories[Math.min(active, count - 1)]
  const previous = () => setActive((index) => (index - 1 + count) % count)
  const next = () => setActive((index) => (index + 1) % count)

  return (
    <div
      className="relative mt-10"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div
        role="group"
        aria-roledescription="carousel"
        aria-label={t('landing.categoriesTitle')}
        tabIndex={0}
        className="relative mx-auto h-[360px] max-w-5xl select-none touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-4 focus-visible:ring-offset-paper sm:h-[420px] lg:h-[450px]"
        style={{ perspective: '1400px' }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') { event.preventDefault(); previous() }
          if (event.key === 'ArrowRight') { event.preventDefault(); next() }
        }}
        onPointerDown={(event) => {
          dragStart.current = event.clientX
          dragged.current = false
        }}
        onPointerMove={(event) => {
          if (dragStart.current !== null && Math.abs(event.clientX - dragStart.current) > 10) dragged.current = true
        }}
        onPointerUp={(event) => {
          if (dragStart.current === null) return
          const delta = event.clientX - dragStart.current
          dragStart.current = null
          if (Math.abs(delta) > 40) {
            if (delta < 0) next()
            else previous()
          }
        }}
        onPointerCancel={() => { dragStart.current = null }}
        onClickCapture={(event) => {
          if (!dragged.current) return
          event.preventDefault()
          event.stopPropagation()
          dragged.current = false
        }}
      >
        {categories.map((category, index) => {
          const offset = shortestOffset(index, active, count)
          const distance = Math.abs(offset)
          const visible = distance <= 1
          const image = categoryImage(category)
          const style = {
            transform: `translate(-50%, -50%) translateX(${offset * 62}%) translateZ(${distance === 0 ? 0 : -140}px) rotateY(${distance === 0 ? 0 : offset * -14}deg) scale(${distance === 0 ? 1 : 0.84})`,
            opacity: visible ? (distance === 0 ? 1 : 0.55) : 0,
            zIndex: 20 - distance,
            pointerEvents: visible ? 'auto' as const : 'none' as const
          }
          return (
            <Link
              key={category.id}
              to={`/courses?category=${category.slug}`}
              aria-hidden={!visible}
              tabIndex={visible ? 0 : -1}
              style={style}
              className={cn(
                'group absolute left-1/2 top-1/2 w-[78%] max-w-[520px] overflow-hidden rounded-card border border-line bg-surface shadow-lift transition-[transform,opacity] duration-500 ease-out sm:w-[60%] lg:w-[52%]',
                distance > 0 && 'pointer-events-none blur-[0.3px]'
              )}
            >
              <div className="relative aspect-[16/10] overflow-hidden bg-brand-900">
                {visible && image ? (
                  <img src={image} alt="" width={640} height={400} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-700 to-brand-900 text-white">
                    <CategoryIcon name={category.name} className="h-14 w-14" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-brand-900/90 via-brand-900/25 to-transparent" />
                <div className="absolute left-4 top-4 flex items-center gap-2">
                  <span className="rounded-full border border-white/15 bg-black/35 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
                    {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
                  </span>
                </div>
                <div className="absolute inset-x-5 bottom-5 text-white">
                  <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
                    <CategoryIcon name={category.name} className="h-3.5 w-3.5" />
                    {t('landing.courseCount', { count: category.courseCount })}
                  </div>
                  <h3 className="font-display text-2xl font-bold leading-tight sm:text-3xl">{category.name}</h3>
                  {category.description && <p className="mt-1.5 line-clamp-2 max-w-md text-sm text-white/80">{category.description}</p>}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{category.name}</p>
                  <p className="text-xs text-muted">{t('landing.courseCount', { count: category.courseCount })}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                  {t('cards.view')} <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
          )
        })}
      </div>

      <button type="button" onClick={previous} aria-label={t('common.prev')} className="absolute left-0 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface/90 text-ink shadow-card backdrop-blur transition-colors hover:border-brand-300 hover:text-brand-700 sm:left-2">
        <ArrowLeft className="h-5 w-5" />
      </button>
      <button type="button" onClick={next} aria-label={t('common.next')} className="absolute right-0 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface/90 text-ink shadow-card backdrop-blur transition-colors hover:border-brand-300 hover:text-brand-700 sm:right-2">
        <ArrowRight className="h-5 w-5" />
      </button>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-0.5">
        {categories.map((category, index) => (
          <button
            key={category.id}
            type="button"
            onClick={() => setActive(index)}
            aria-label={category.name}
            aria-current={index === active}
            className="flex h-6 items-center justify-center px-1"
          >
            <span
              className={cn(
                'block h-2 rounded-full transition-all duration-300',
                index === active ? 'w-7 bg-brand-500' : 'w-2 bg-line hover:bg-brand-300'
              )}
            />
          </button>
        ))}
        <span className="sr-only" aria-live="polite">{current.name}</span>
      </div>
    </div>
  )
}
