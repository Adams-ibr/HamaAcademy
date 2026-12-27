import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Search as SearchIcon, TrendingUp, Users } from 'lucide-react'
import type { AdminCategory, AdminCourseListResult, PublicInstructor } from '../lib/api/auth'
import { useLearning } from '../lib/api/learning'
import { CourseCard } from '../components/cards'
import { Avatar, Badge, LoadError } from '../components/ui'

export default function Search() {
  const nav = useNavigate()
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const urlQuery = params.get('q') ?? ''
  const [q, setQ] = useState(urlQuery)
  const [term, setTerm] = useState(urlQuery.trim())
  // Follow the address when it changes, for example on back or a new search from the header.
  useEffect(() => { setQ(q => q.trim() === urlQuery.trim() ? q : urlQuery) }, [urlQuery])
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(q.trim())
      setParams(q.trim() ? { q: q.trim() } : {}, { replace: true })
    }, 250)
    return () => clearTimeout(timer)
  }, [q, setParams])
  const { data: categories, error: categoryError, request: loadCategories } = useLearning<{ categories: AdminCategory[] }>('categories')
  const { data: instructors, error: instructorError, request: loadInstructors } = useLearning<{ instructors: PublicInstructor[] }>('instructors')
  const { data: courses, error, request: loadCourses } = useLearning<AdminCourseListResult>(`courses?limit=6&search=${encodeURIComponent(term)}`)
  const s = term.toLowerCase()
  const results = {
    courses: courses?.courses ?? [],
    instructors: instructors?.instructors.filter(i => [i.name,i.title,...i.skills].join(' ').toLowerCase().includes(s)) ?? [],
    categories: categories?.categories.filter(c => c.name.toLowerCase().includes(s)) ?? []
  }

  return (
    <div className="container-page py-10">
      <h1 className="sr-only">{t('nav.searchCourses')}</h1>
      <div className="relative mx-auto max-w-2xl">
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')}
          className="input-base py-3.5 pl-12 text-base"
          autoFocus
        />
      </div>

      {(error || categoryError || instructorError) && <LoadError className="mx-auto mt-8 max-w-2xl" message={error || categoryError || instructorError} onRetry={() => {
        if (error) void loadCourses()
        if (categoryError) void loadCategories()
        if (instructorError) void loadInstructors()
      }} />}
      {!q.trim() ? (
        <div className="mx-auto mt-8 max-w-2xl space-y-6">
          <div>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">{t('search.popular')}</h2>
            <div className="flex flex-wrap gap-2">
              {categories?.categories.slice(0,8).map(c => c.name).map((p) => (
                <button key={p} onClick={() => setQ(p)} className="chip hover:border-brand-300 hover:text-brand-700">{p}</button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto mt-8 max-w-4xl space-y-8">
          {results.courses.length > 0 && (
            <div>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-ink">
                <TrendingUp className="h-5 w-5 text-brand-500" /> {t('search.courses', { count: results.courses.length })}
              </h2>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {results.courses.slice(0, 6).map((c) => <CourseCard key={c.id} course={c} />)}
              </div>
            </div>
          )}
          {results.instructors.length > 0 && (
            <div>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-ink">
                <Users className="h-5 w-5 text-brand-500" /> {t('search.instructors', { count: results.instructors.length })}
              </h2>
              <div className="space-y-2">
                {results.instructors.slice(0, 4).map((ins) => (
                  <button key={ins.id} onClick={() => nav(`/instructors/${ins.id}`)} className="card flex w-full items-center gap-3 p-4 text-left transition-shadow hover:shadow-lift">
                    <Avatar name={ins.name} size="md" />
                    <div className="flex-1">
                      <p className="font-semibold text-ink">{ins.name}</p>
                      <p className="text-sm text-muted">{ins.title}</p>
                    </div>
                    <Badge color="line">{t('search.students', { count: ins.studentCount ?? 0 })}</Badge>
                  </button>
                ))}
              </div>
            </div>
          )}
          {results.categories.length > 0 && (
            <div>
              <h2 className="mb-3 text-lg font-semibold text-ink">{t('search.categories')}</h2>
              <div className="flex flex-wrap gap-2">
                {results.categories.map((c) => (
                  <button key={c.id} onClick={() => nav(`/courses?category=${c.slug}`)} className="chip hover:border-brand-300 hover:text-brand-700">{c.name}</button>
                ))}
              </div>
            </div>
          )}
          {(!courses || term !== q.trim()) && !error && <p>{t('search.searching')}</p>}
          {courses && instructors && categories && term === q.trim() && results.courses.length === 0 && results.instructors.length === 0 && results.categories.length === 0 && (
            <div className="card p-12 text-center">
              <p className="font-display text-lg font-semibold text-ink">{t('search.noResults', { query: q })}</p>
              <p className="mt-1 text-sm text-muted">{t('search.noResultsBody')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
