import type { Storage } from './progress.ts'

export type Answers = Record<string, string | string[]>

/** Answers of attempts in progress, for one student. They outlive the app and an expired sign-in. */
export class AnswerStore {
  private storage: Storage
  private key: string
  private last: Promise<unknown> = Promise.resolve()

  constructor(storage: Storage, userId: string) {
    this.storage = storage
    this.key = `hama.answers.${userId}`
  }

  /** One job at a time, so that fast typing is saved in order. */
  private inOrder<T>(job: () => Promise<T>) {
    const result = this.last.then(job)
    this.last = result.catch(() => {})
    return result
  }
  private async all(): Promise<Record<string, Answers>> {
    try {
      const value = JSON.parse(await this.storage.getItem(this.key) ?? '{}')
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch { return {} } // Unreadable, so start again.
  }

  read = (attempt: string) => this.inOrder(async () => (await this.all())[attempt] ?? {})
  keep = (attempt: string, answers: Answers) => this.inOrder(async () =>
    this.storage.setItem(this.key, JSON.stringify({ ...await this.all(), [attempt]: answers })))
  /** After the attempt has ended. */
  drop = (attempt: string) => this.inOrder(async () => {
    const { [attempt]: _, ...rest } = await this.all()
    if (Object.keys(rest).length) await this.storage.setItem(this.key, JSON.stringify(rest))
    else await this.storage.removeItem(this.key)
  })
  clear = () => this.inOrder(() => this.storage.removeItem(this.key))
}

/** The wording for an attempt that the server will never accept, or undefined when sending it again may work. */
export function attemptOver(error: unknown) {
  const code = (error as { details?: { code?: unknown } } | undefined)?.details?.code
  if (code === 'attempt_expired') return 'quiz.expired' as const
  return code === 'attempts_used' || code === 'attempt_not_started' ? 'quiz.over' as const : undefined
}

export const secondsLeft = (deadline: number, now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000))
