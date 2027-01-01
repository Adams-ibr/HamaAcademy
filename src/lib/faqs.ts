import type { TFunction } from 'i18next'

export function getFaqs(t: TFunction): { q: string; a: string }[] {
  return [
    { q: t('faqItems.certsQ'), a: t('faqItems.certsA') },
    { q: t('faqItems.questionQ'), a: t('faqItems.questionA') },
    { q: t('faqItems.deadlinesQ'), a: t('faqItems.deadlinesA') },
    { q: t('faqItems.ordersQ'), a: t('faqItems.ordersA') }
  ]
}
