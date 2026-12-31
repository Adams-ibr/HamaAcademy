const CATEGORY_IMAGES: Record<string, string> = {
  business: '/category-images/business.webp',
  'cloud-engineering': '/category-images/cloud-engineering.webp',
  cybersecurity: '/category-images/cybersecurity.webp',
  'data-science': '/category-images/data-science.webp',
  design: '/category-images/design.webp',
  finance: '/category-images/finance.webp',
  'personal-development': '/category-images/personal-development.webp',
  programming: '/category-images/programming.webp'
}

const ALIASES: Record<string, string> = {
  cloud: 'cloud-engineering',
  cloudcomputing: 'cloud-engineering',
  devops: 'cloud-engineering',
  cyber: 'cybersecurity',
  security: 'cybersecurity',
  data: 'data-science',
  dataanalytics: 'data-science',
  ai: 'data-science',
  machinelearning: 'data-science',
  creative: 'design',
  art: 'design',
  personalgrowth: 'personal-development',
  personaldevelopment: 'personal-development',
  selfdevelopment: 'personal-development',
  code: 'programming',
  software: 'programming',
  development: 'programming',
  web: 'programming',
  finance: 'finance',
  accounting: 'finance',
  money: 'finance',
  business: 'business',
  marketing: 'business',
  management: 'business'
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

export function categoryImage(category: { slug?: string; name?: string }) {
  const slug = (category.slug ?? '').toLowerCase()
  if (CATEGORY_IMAGES[slug]) return CATEGORY_IMAGES[slug]
  const name = normalize(category.name ?? '')
  if (CATEGORY_IMAGES[name]) return CATEGORY_IMAGES[name]
  const alias = ALIASES[name]
  return alias ? CATEGORY_IMAGES[alias] : null
}
