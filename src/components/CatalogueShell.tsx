import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from './ui'

export const catalogueGrid = 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'

export function CatalogueHeader({ title, description, children, embedded }: {
  title?: string
  description?: string
  children: ReactNode
  embedded?: boolean
}) {
  const { t } = useTranslation()
  return (
    <section className="border-b border-line bg-surface">
      <div className={embedded ? 'py-8' : 'container-page py-10'}>
        <p className="text-sm font-semibold text-brand-700">{t('catalog.courseCatalog')}</p>
        <h1 className="mt-1 font-display text-3xl font-bold text-ink">{title ?? t('catalog.exploreCourses')}</h1>
        <p className="mt-2 max-w-xl text-muted">{description ?? t('catalog.heroDesc')}</p>
        <div className="mt-6 max-w-2xl">{children}</div>
      </div>
    </section>
  )
}

export function CatalogueResultsLoading() {
  const { t } = useTranslation()
  return (
    <div role="status">
      <span className="sr-only">{t('common.loading')}</span>
      <div className={catalogueGrid} aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="card overflow-hidden">
            <Skeleton className="aspect-video w-full rounded-none" />
            <div className="space-y-3 p-4">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-5 w-16" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function CatalogueShell() {
  return (
    <>
      <CatalogueHeader><Skeleton className="h-11 w-full" /></CatalogueHeader>
      <div className="container-page py-8">
        <div className="mb-6 space-y-4" aria-hidden="true">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-10 w-28" />
        </div>
        <CatalogueResultsLoading />
      </div>
    </>
  )
}
