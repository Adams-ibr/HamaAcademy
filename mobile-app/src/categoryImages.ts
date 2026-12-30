import type { ImageSourcePropType } from 'react-native'

const CATEGORY_IMAGES: Record<string, ImageSourcePropType> = {
  business: require('../assets/categories/business.jpg'),
  'cloud-engineering': require('../assets/categories/cloud-engineering.jpg'),
  cybersecurity: require('../assets/categories/cybersecurity.jpg'),
  'data-science': require('../assets/categories/data-science.jpg'),
  design: require('../assets/categories/design.jpg'),
  finance: require('../assets/categories/finance.jpg'),
  'personal-development': require('../assets/categories/personal-development.jpg'),
  programming: require('../assets/categories/programming.jpg')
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
