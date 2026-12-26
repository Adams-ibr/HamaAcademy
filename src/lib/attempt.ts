export type Answers = Record<string, string | string[]>

const PREFIX = 'hama.attempt.'

/** Answers that the server does not have yet. They stay in this browser until they are sent, so a reload loses nothing. */
const key = (userId: string, attemptId: string) => `${PREFIX}${userId}.${attemptId}`

export function loadAnswers(userId: string, attemptId: string): Answers {
  try {
    const saved = JSON.parse(localStorage.getItem(key(userId, attemptId)) ?? '{}')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  } catch { return {} }
}
export function keepAnswers(userId: string, attemptId: string, answers: Answers) {
  try { localStorage.setItem(key(userId, attemptId), JSON.stringify(answers)) } catch { /* Storage is full or switched off. */ }
}
export function dropAnswers(userId: string, attemptId: string) {
  try { localStorage.removeItem(key(userId, attemptId)) } catch { /* As above. */ }
}
/** For someone who signs out: the next person at this computer must not find them. An expired session keeps them. */
export function clearAnswers() {
  try {
    const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    names.forEach((name) => { if (name?.startsWith(PREFIX)) localStorage.removeItem(name) })
  } catch { /* As above. */ }
}

const codeOf = (err: unknown) => (err as { body?: { code?: string } | null } | undefined)?.body?.code

/** Why the server will never accept this attempt, or undefined when sending it again may work. */
export function attemptOver(err: unknown): 'expired' | 'used' | undefined {
  const code = codeOf(err)
  if (code === 'attempt_expired') return 'expired'
  return ['attempts_used', 'attempt_not_started', 'attempt_submitted'].includes(code ?? '') ? 'used' : undefined
}
/** The stored result of an attempt that has ended, if it was scored. */
export const endedResult = <Result>(err: unknown) => (err as { body?: { result?: Result } | null } | undefined)?.body?.result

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
