import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { errorMessage } from '../lib/errorMessage'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Filter, SlidersHorizontal } from 'lucide-react'
import { CourseCard } from '../components/cards'
import { Button, FormError, LoadError, SearchInput, Skeleton } from '../components/ui'
import { cn } from '../lib/utils'
import { EASE, Reveal } from '../lib/motion'
import { motion } from 'framer-motion'
import { catalogueFilters, LEVELS, withFilters } from '../lib/catalogue'
import { publicApi } from '../lib/api/auth'
import type { AdminCategory, AdminCourse } from '../lib/api/auth'

const PAGE = 24

export default function Courses() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [categories, setCategories] = useState<AdminCategory[]>([])
  const [courses, setCourses] = useState<AdminCourse[]>([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // The address holds the filters, so that a reload, a link and the back button keep them.
  const { pathId, category, term, sort, level, price, certOnly } = catalogueFilters(params)
  const change = (patch: Parameters<typeof withFilters>[1]) => setParams(withFilters(params, patch), { state: { keepScroll: true } })
  const [search, setSearch] = useState(term)
  const [attempt, setAttempt] = useState(0)
  const [showFilters, setShowFilters] = useState(level !== 'all' || price !== 'all' || certOnly)

  const load = useCallback((offset: number) => publicApi.listCourses({
    search: term, category, pathId: pathId ?? undefined, sort, limit: PAGE, offset,
    level: level === 'all' ? undefined : level, price: price === 'all' ? undefined : price, certificate: certOnly
  }), [term, category, pathId, sort, level, price, certOnly])
  // The list that is on screen. An answer for an earlier one is ignored.
  const shown = useRef(load)

  useEffect(() => {
    shown.current = load
    setError(null)
    setMoreError(null)
    setLoadingMore(false)
    setLoading(true)
    Promise.all([publicApi.listCategories(), load(0)])
      .then(([cats, page]) => {
        if (shown.current !== load) return
        setCategories(cats.categories)
        setCourses(page.courses)
        setTotal(page.total ?? page.courses.length)
        setHasMore(page.hasMore)
      })
      .catch((err) => {
        if (shown.current !== load) return
        setError(errorMessage(err))
        setCourses([])
      })
      .finally(() => { if (shown.current === load) setLoading(false) })
  }, [load, attempt])

  const loadMore = async () => {
    setLoadingMore(true)
    setMoreError(null)
    try {
      const page = await load(courses.length)
      if (shown.current !== load) return
      // A course published meanwhile moves the pages along, so one can come twice.
      const fresh = page.courses.filter((c) => !courses.some((known) => known.id === c.id))
      setCourses([...courses, ...fresh])
      if (page.total !== undefined) setTotal(page.total)
      setHasMore(page.hasMore && fresh.length > 0)
    } catch (err) {
      if (shown.current === load) setMoreError(errorMessage(err))
    } finally {
      if (shown.current === load) setLoadingMore(false)
    }
  }

  // Follow the address when it changes, for example on back.
  useEffect(() => { setSearch((now) => now.trim() === term ? now : term) }, [term])
  // Wait for a pause, so typing does not trigger one request per key.
  useEffect(() => {
    if (search.trim() === term) return
    const timer = setTimeout(() => setParams(withFilters(params, { term: search.trim() }), { replace: true, state: { keepScroll: true } }), 300)
    return () => clearTimeout(timer)
  }, [search, term, params, setParams])

  const activeCategory = categories.find((c) => c.slug === category)

  return (
    <div>
      <section className="border-b border-line bg-surface">
        <div className="container-page py-10">
          <Reveal>
            <p className="text-sm font-semibold text-brand-700">{t('catalog.courseCatalog')}</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-ink">
              {activeCategory ? t('catalog.categoryCourses', { name: activeCategory.name }) : t('catalog.exploreCourses')}
            </h1>
            <p className="mt-2 max-w-xl text-muted">{activeCategory?.description ?? t('catalog.heroDesc')}</p>
            <div className="mt-6 max-w-2xl">
              <SearchInput value={search} onChange={setSearch} placeholder={t('catalog.searchPlaceholder')} />
            </div>
          </Reveal>
        </div>
      </section>

      <section className="container-page py-8">
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            aria-pressed={category === 'all'}
            onClick={() => change({ category: 'all' })}
            className={cn('chip shrink-0', category === 'all' && 'border-brand-500 bg-brand-50 text-brand-700')}
          >
            {t('catalog.all')}
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.slug}
              onClick={() => change({ category: c.slug })}
              className={cn('chip shrink-0', category === c.slug && 'border-brand-500 bg-brand-50 text-brand-700')}
            >
              {c.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className="btn-outline">
            <Filter className="h-4 w-4" /> {t('catalog.filters')} <ChevronDown className={cn('h-4 w-4 transition-transform', showFilters && 'rotate-180')} />
          </button>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <span className="hidden text-muted sm:inline">{t('catalog.coursesCount', { count: total })}</span>
            <div className="hidden items-center gap-2 text-muted md:flex">
              <SlidersHorizontal className="h-4 w-4" />
              <select aria-label={t('catalog.sort')} value={sort} onChange={(e) => change({ sort: e.target.value })} className="input-base w-auto py-1.5 pr-8">
                <option value="popular">{t('catalog.mostPopular')}</option>
                <option value="rating">{t('catalog.highestRated')}</option>
                <option value="new">{t('catalog.newest')}</option>
                <option value="price-asc">{t('catalog.priceLowHigh')}</option>
                <option value="price-desc">{t('catalog.priceHighLow')}</option>
              </select>
            </div>
          </div>
        </div>

        {showFilters && (
          <motion.div
            key="filters"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="card mt-4 grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="catalog-level" className="label-base">{t('catalog.level')}</label>
                <select id="catalog-level" value={level} onChange={(e) => change({ level: e.target.value })} className="input-base">
                  <option value="all">{t('catalog.allLevels')}</option>
                  {LEVELS.map((l) => <option key={l} value={l}>{t(`cards.level_${l.toLowerCase()}`)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="catalog-price" className="label-base">{t('catalog.price')}</label>
                <select id="catalog-price" value={price} onChange={(e) => change({ price: e.target.value })} className="input-base">
                  <option value="all">{t('catalog.allPrices')}</option>
                  <option value="free">{t('catalog.free')}</option>
                  <option value="paid">{t('catalog.paid')}</option>
                  <option value="discount">{t('catalog.onSale')}</option>
                </select>
              </div>
              <div>
                <p className="label-base">{t('catalog.certificate')}</p>
                <label className="flex items-center gap-2 pt-2 text-sm text-ink">
                  <input type="checkbox" checked={certOnly} onChange={(e) => change({ certOnly: e.target.checked })} className="h-4 w-4 rounded border-line accent-brand-500" />
                  {t('catalog.certificateAvailable')}
                </label>
              </div>
              <div className="md:hidden">
                <label htmlFor="catalog-sort" className="label-base">{t('catalog.sort')}</label>
                <select id="catalog-sort" value={sort} onChange={(e) => change({ sort: e.target.value })} className="input-base">
                  <option value="popular">{t('catalog.mostPopular')}</option>
                  <option value="rating">{t('catalog.highestRated')}</option>
                  <option value="new">{t('catalog.newest')}</option>
                  <option value="price-asc">{t('catalog.priceLowHigh')}</option>
                  <option value="price-desc">{t('catalog.priceHighLow')}</option>
                </select>
              </div>
            </div>
          </motion.div>
        )}

        <div className="mt-6">
          {!loading && !error && courses.length > 0 && <h2 className="sr-only">{t('catalog.coursesCount', { count: total })}</h2>}
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-80" />)}
            </div>
          ) : error ? <LoadError onRetry={() => setAttempt((n) => n + 1)} /> : courses.length === 0 ? (
            <div className="card p-10 text-center">
              <p className="font-display text-lg font-semibold text-ink">{t('catalog.noResults')}</p>
              <p className="mt-1 text-sm text-muted">{t('catalog.noResultsBody')}</p>
              <Button variant="outline" className="mt-4" onClick={() => { setSearch(''); change({ term: '', level: 'all', price: 'all', certOnly: false }) }}>{t('catalog.clearFilters')}</Button>
            </div>
          ) : (
            <motion.div layout className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {courses.map((c) => (
                <motion.div key={c.id} layout initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                  <CourseCard course={c} />
                </motion.div>
              ))}
            </motion.div>
          )}
          {!loading && !error && hasMore && (
            <div className="mt-8 flex flex-col items-center gap-3">
              <FormError>{moreError}</FormError>
              <Button variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>{t('catalog.loadMore')}</Button>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
