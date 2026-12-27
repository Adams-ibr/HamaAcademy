import { publicApi } from './api/auth'
import { catalogueFilters, type CatalogueFilters } from './catalogue'

export function loadCataloguePage(filters: CatalogueFilters, offset = 0) {
  const { term, category, pathId, sort, level, price, certOnly } = filters
  return publicApi.listCourses({
    search: term,
    category,
    pathId: pathId ?? undefined,
    sort,
    limit: 24,
    offset,
    level: level === 'all' ? undefined : level,
    price: price === 'all' ? undefined : price,
    certificate: certOnly
  })
}

/** The public API client shares these in-flight reads with the mounted route. */
export function warmCatalogue(search: string) {
  const filters = catalogueFilters(new URLSearchParams(search))
  void Promise.allSettled([loadCataloguePage(filters), publicApi.listCategories()])
}
