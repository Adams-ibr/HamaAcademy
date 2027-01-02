import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { errorMessage } from '../lib/errorMessage'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Filter, SlidersHorizontal } from 'lucide-react'
import { CourseCard } from '../components/cards'
import { CatalogueHeader, CatalogueResultsLoading, catalogueGrid } from '../components/CatalogueShell'
import { Button, FormError, LoadError, SearchInput, Skeleton } from '../components/ui'
import { cn } from '../lib/utils'
import { EASE } from '../lib/motion'
import { motion } from 'framer-motion'
import { catalogueFilters, LEVELS, withFilters } from '../lib/catalogue'
import { loadCataloguePage } from '../lib/catalogueData'
import { publicApi } from '../lib/api/auth'
import type { AdminCategory, AdminCourse } from '../lib/api/auth'

export default function Courses({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [categories, setCategories] = useState<AdminCategory[] | null>(null)
  const [categoryError, setCategoryError] = useState(false)
  const [categoryAttempt, setCategoryAttempt] = useState(0)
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

  const load = useCallback((offset: number) => loadCataloguePage(
    { term, category, pathId, sort, level, price, certOnly }, offset
  ), [term, category, pathId, sort, level, price, certOnly])
  // The list that is on screen. An answer for an earlier one is ignored.
  const shown = useRef<typeof load | null>(null)

  useEffect(() => {
    let active = true
    setCategoryError(false)
    publicApi.listCategories().then(({ categories }) => {
      if (active) setCategories(categories)
    }).catch(() => {
      if (active) setCategoryError(true)
    })
    return () => { active = false }
  }, [categoryAttempt])

  useEffect(() => {
    let active = true
    shown.current = load
    setError(null)
    setMoreError(null)
    setLoadingMore(false)
    setLoading(true)
    load(0)
      .then((page) => {
        if (!active) return
        setCourses(page.courses)
        setTotal(page.total ?? page.courses.length)
        setHasMore(page.hasMore)
      })
      .catch((err) => {
        if (!active) return
        setError(errorMessage(err))
        setCourses([])
      })
      .finally(() => { if (active) setLoading(false) })
    return () => {
      active = false
      shown.current = null
    }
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

  const activeCategory = categories?.find((c) => c.slug === category)

  return (
    <div>
      <CatalogueHeader embedded={embedded} title={activeCategory ? t('catalog.categoryCourses', { name: activeCategory.name }) : undefined}
        description={activeCategory?.description}>
        <SearchInput value={search} onChange={setSearch} placeholder={t('catalog.searchPlaceholder')} />
      </CatalogueHeader>

      <section className={embedded ? 'py-8' : 'container-page py-8'}>
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            aria-pressed={category === 'all'}
            onClick={() => change({ category: 'all' })}
            className={cn('chip shrink-0', category === 'all' && 'border-brand-500 bg-brand-50 text-brand-700')}
          >
            {t('catalog.all')}
          </button>
          {categories?.map((c) => (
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
          {!categories && (categoryError ? (
            <button type="button" className="chip shrink-0" onClick={() => setCategoryAttempt((value) => value + 1)}>
              {t('common.retry')}
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-2" aria-hidden="true">
              <Skeleton className="h-7 w-20 rounded-full" />
              <Skeleton className="h-7 w-28 rounded-full" />
              <Skeleton className="h-7 w-24 rounded-full" />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className="btn-outline">
            <Filter className="h-4 w-4" /> {t('catalog.filters')} <ChevronDown className={cn('h-4 w-4 transition-transform', showFilters && 'rotate-180')} />
          </button>
          <div className="ml-auto flex items-center gap-2 text-sm">
            {!loading && !error && (
              <span className="text-muted">{t('catalog.coursesCount', { count: total })}</span>
            )}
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
            <CatalogueResultsLoading />
          ) : error ? <LoadError onRetry={() => setAttempt((n) => n + 1)} /> : courses.length === 0 ? (
            <div className="card p-10 text-center">
              <p className="font-display text-lg font-semibold text-ink">{t('catalog.noResults')}</p>
              <p className="mt-1 text-sm text-muted">{t('catalog.noResultsBody')}</p>
              <Button variant="outline" className="mt-4" onClick={() => { setSearch(''); change({ term: '', level: 'all', price: 'all', certOnly: false }) }}>{t('catalog.clearFilters')}</Button>
            </div>
          ) : (
            <div className={catalogueGrid}>
              {courses.map((c, index) => (
                <CourseCard key={c.id} course={c} courseBase={embedded ? '/discover' : '/courses'} priority={index < 2} />
              ))}
            </div>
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
