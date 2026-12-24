export function correctAnswer(type: string, key: string | null, given: unknown): boolean {
  if (!key?.trim() || type === 'essay') return false
  if (type === 'multi') {
    const expected = new Set(key.split('|'))
    return Array.isArray(given) && given.length === expected.size &&
      new Set(given).size === expected.size && given.every(index => expected.has(index))
  }
  return typeof given === 'string' && given.trim().toLowerCase() === key.trim().toLowerCase()
}

export interface Charge {
  status: string
  reference: string
  amount: number
  currency: string
}

export function matchesPayment(order: { payment_reference: string; total: number }, charge?: Charge) {
  return charge?.status === 'success' && charge.reference === order.payment_reference &&
    charge.currency === 'NGN' && charge.amount > 0 && charge.amount === Math.round(Number(order.total) * 100)
}

export function publicPreview(course: { sections: { id: string; title: string; lessons: {
  id: string; title: string; type: string; duration: number
}[] }[]; assessments: unknown[] }) {
  const { assessments: _private, sections, ...metadata } = course
  return {
    ...metadata,
    sections: sections.map(({ id, title, lessons }) => ({
      id, title, lessons: lessons.map(({ id, title, type, duration }) => ({ id, title, type, duration }))
    }))
  }
}
