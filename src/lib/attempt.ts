export type Answers = Record<string, string | string[]>

/** Answers of an attempt in progress. They stay in this browser until the attempt ends, so a reload loses nothing. */
const key = (attemptId: string) => `hama.attempt.${attemptId}`

export function loadAnswers(attemptId: string): Answers {
  try {
    const saved = JSON.parse(localStorage.getItem(key(attemptId)) ?? '{}')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  } catch { return {} }
}
export function keepAnswers(attemptId: string, answers: Answers) {
  try { localStorage.setItem(key(attemptId), JSON.stringify(answers)) } catch { /* Storage is full or switched off. */ }
}
export function dropAnswers(attemptId: string) {
  try { localStorage.removeItem(key(attemptId)) } catch { /* As above. */ }
}

/** Why the server will never accept this attempt, or undefined when sending it again may work. */
export function attemptOver(err: unknown): 'expired' | 'used' | undefined {
  const code = (err as { body?: { code?: string } | null } | undefined)?.body?.code
  if (code === 'attempt_expired') return 'expired'
  return code === 'attempts_used' || code === 'attempt_not_started' ? 'used' : undefined
}
