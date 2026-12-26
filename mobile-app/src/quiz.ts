import type { Storage } from './progress.ts'

export type Answers = Record<string, string | string[]>

/** Answers that the server does not have yet, for one student. They outlive the app and an expired sign-in. */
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

const codeOf = (error: unknown) => (error as { details?: { code?: unknown } } | undefined)?.details?.code

/** The wording for an attempt that the server will never accept, or undefined when sending it again may work. */
export function attemptOver(error: unknown) {
  const code = codeOf(error)
  if (code === 'attempt_expired') return 'quiz.expired' as const
  return ['attempts_used', 'attempt_not_started', 'attempt_submitted'].includes(code as string) ? 'quiz.over' as const : undefined
}
/**
 * The wording for a last attempt whose time ran out before it was handed in. The learner may not have heard of it yet.
 * Undefined while another one is running, and from a server that does not say.
 */
export function timeoutNote({ timedOut, attempt }: { timedOut?: { scored: boolean } | null; attempt?: object | null }) {
  return !timedOut || attempt ? undefined : timedOut.scored ? 'quiz.fromDraft' as const : 'quiz.expired' as const
}
/** The stored result of an attempt that has ended, if it was scored. */
export const endedResult = <Result>(error: unknown) => (error as { details?: { result?: Result } } | undefined)?.details?.result

export const secondsLeft = (deadline: number, now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000))

type Local = { keep: (answers: Answers) => unknown; drop: () => unknown }

/**
 * Sends the answers of one attempt to the server while the learner works, so that they count if the time runs out.
 * What the server does not have yet is also kept on this device.
 */
export class DraftSync {
  answers: Answers
  /** Something was changed on this device, so it is the one in use. */
  touched = false
  private saved: string
  private send: (answers: Answers) => Promise<unknown>
  private local: Local
  private ended: () => void
  private wait: number
  private stopped = false
  private unsent = false
  private timer?: ReturnType<typeof setTimeout>
  private saving?: Promise<void>

  /** `kept` is what this device still had to send. Its answers win over the ones on the server. */
  constructor(options: { draft: Answers; kept: Answers; send: (answers: Answers) => Promise<unknown>; local: Local; ended: () => void; wait?: number }) {
    this.saved = JSON.stringify(options.draft)
    this.answers = { ...options.draft, ...options.kept }
    this.send = options.send
    this.local = options.local
    this.ended = options.ended
    this.wait = options.wait ?? 2000
    if (this.dirty) this.plan(0)
  }

  /** The server does not have the latest answers. */
  get dirty() { return JSON.stringify(this.answers) !== this.saved }

  edit = (answers: Answers) => {
    this.answers = answers
    this.touched = true
    this.local.keep(answers)
    this.plan(this.wait)
  }
  private plan(wait: number) {
    if (this.stopped) return
    this.timer ??= setTimeout(() => { this.timer = undefined; void this.flush() }, wait)
  }
  flush = (): Promise<void> => {
    this.saving ??= this.push().finally(() => { this.saving = undefined; if (this.unsent) this.plan(this.wait) })
    return this.saving
  }
  private async push() {
    this.unsent = false
    if (this.stopped || !this.dirty) return
    const sent = this.answers
    try {
      await this.send(sent)
      this.saved = JSON.stringify(sent)
      this.unsent = this.dirty
      if (!this.dirty) this.local.drop()
    } catch (error) {
      const code = codeOf(error)
      if (code === 'attempt_ended') {
        if (!this.stopped) { this.stop(); this.ended() }
      } else if (code !== 'answers_too_large') this.plan(10000) // Too large: the next change tries again.
    }
  }
  stop = () => {
    this.stopped = true
    clearTimeout(this.timer)
    this.timer = undefined
  }
}

const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

/**
 * Hands in an attempt whose time is up. A device without anything newer than the server asks for the stored draft to
 * be scored, so that a forgotten one cannot replace real answers with old or empty ones. Tries again until after the
 * server's allowance of 30 seconds, when it must have closed the attempt. Undefined when no longer `active`.
 */
export async function finishAttempt<Result>({ sync, send, failed, active, wait = pause, now = Date.now }: {
  sync: DraftSync
  send: (body: { answers: Answers } | { fromDraft: true }) => Promise<Result>
  /** What to tell the learner meanwhile, if anything. */
  failed: (note?: 'unsaved' | 'saved') => void
  active: () => boolean
  wait?: (ms: number) => Promise<void>
  now?: () => number
}): Promise<Result | undefined> {
  const until = now() + 40000
  // The device in use goes first.
  if (!sync.touched && !sync.dirty) await wait(5000)
  for (let next = 1000; active(); next = Math.min(next * 2, 8000)) {
    const last = now() >= until
    try { return await send(sync.dirty ? { answers: sync.answers } : { fromDraft: true }) }
    catch (error) {
      if (last || attemptOver(error)) throw error
      const quiet = codeOf(error) === 'attempt_running' || !Object.keys(sync.answers).length
      failed(sync.dirty ? 'unsaved' : quiet ? undefined : 'saved')
    }
    await wait(next)
  }
}
