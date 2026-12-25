import i18n from './i18n'
import { formatDuration as duration, formatPrice as price, greetingKey, timeAgoParts } from './utils'

// The formatters from utils, worded in the language on screen.

export const formatPrice = (amount?: number) => price(amount, i18n.t('common.free'))

export const formatDuration = (minutes?: number) =>
  duration(minutes, (unit, values) => i18n.t(`common.${unit}`, values))

export function timeAgo(date?: string) {
  const parts = timeAgoParts(date)
  return parts ? i18n.t(`common.${parts.key}`, { count: parts.count }) : ''
}

export const greeting = () => i18n.t(`common.${greetingKey(new Date().getHours())}`)
