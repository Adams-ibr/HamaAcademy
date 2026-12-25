export const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const

/** The first value is the default, which the address leaves out. */
const CHOICES = {
  sort: ['popular', 'rating', 'new', 'price-asc', 'price-desc'],
  level: ['all', ...LEVELS],
  price: ['all', 'free', 'paid', 'discount']
}

export interface CatalogueFilters {
  pathId: string | null
  category: string
  term: string
  sort: string
  level: string
  price: string
  certOnly: boolean
}

/** Reads the filters from the address. A value that is not offered counts as the default. */
export function catalogueFilters(params: URLSearchParams): CatalogueFilters {
  const choice = (name: keyof typeof CHOICES) => {
    const value = params.get(name)
    return value && CHOICES[name].includes(value) ? value : CHOICES[name][0]
  }
  return {
    pathId: params.get('path'),
    category: params.get('category') || 'all',
    term: (params.get('q') ?? '').trim(),
    sort: choice('sort'), level: choice('level'), price: choice('price'),
    certOnly: params.get('certificate') === 'true'
  }
}

/** The address for the same list with some filters changed. A chosen category leaves the learning path. */
export function withFilters(params: URLSearchParams, patch: Partial<CatalogueFilters>): URLSearchParams {
  const { pathId, category, term, sort, level, price, certOnly } = { ...catalogueFilters(params), ...('category' in patch && { pathId: null }), ...patch }
  const next = new URLSearchParams()
  if (pathId) next.set('path', pathId)
  if (category !== 'all') next.set('category', category)
  if (term) next.set('q', term)
  if (sort !== CHOICES.sort[0]) next.set('sort', sort)
  if (level !== 'all') next.set('level', level)
  if (price !== 'all') next.set('price', price)
  if (certOnly) next.set('certificate', 'true')
  return next
}
