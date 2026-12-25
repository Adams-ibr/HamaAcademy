import type { Client, Course, Enrollment, Lesson } from './api'
import type { ProgressStore } from './progress'

export type Full = Course & { sections: { id: string; title: string; lessons: Lesson[] }[] }
/** Uploaded media links from the server work for an hour, so older content is fetched again. */
export const freshFor = 50 * 60 * 1000

export type Study = {
  course?: Full
  enrollment?: Enrollment
  /** Why the course is not shown. A failed update of a course already on screen is not an error. */
  error: string
  loading: boolean
  /** Why finished lessons have not reached the server. They stay here until a retry succeeds. */
  unsaved: string
  /** The server no longer lets this student into the course, such as after a refund. Nothing more can be saved. */
  closed: boolean
  done: string[]
}

type Failure = { status?: number; message: string }
const minute = 60000

/** One enrolled course: its content, and progress that is saved in the background. */
export class StudySession {
  private api: Client
  private id: string
  private at = 0
  private loading?: Promise<boolean>
  private saving?: Promise<void>
  private pending = new Set<string>()
  private store?: ProgressStore
  /** Set until lessons finished before the app was last closed have been read. */
  private restoring?: Promise<void>
  private place?: string
  private failures = 0
  private retryAt = 0
  private listeners = new Set<() => void>()
  state: Study = { error: '', loading: false, unsaved: '', closed: false, done: [] }

  constructor(api: Client, id: string, store?: ProgressStore) {
    this.api = api
    this.id = id
    this.store = store
    this.restoring = store?.read(id).then(lessons => {
      lessons.forEach(lesson => this.pending.add(lesson))
      if (lessons.length) this.set({})
    }).catch(() => {}).finally(() => { this.restoring = undefined })
  }

  /** Waits for the older lessons, which would otherwise be overwritten. */
  private async keep() {
    await this.restoring
    await this.store?.write(this.id, [...this.pending]).catch(() => {})
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  get = () => this.state

  private set(change: Partial<Study>) {
    const next = { ...this.state, ...change }
    next.done = [...new Set([...(next.enrollment?.completedLessons ?? []), ...this.pending])]
    this.state = next
    this.listeners.forEach(listener => listener())
  }

  lessons = () => this.state.course?.sections.flatMap(section => section.lessons) ?? []

  /** Loads the course unless a recent copy is here already. */
  load = (force = false): Promise<boolean> => {
    if (this.loading) return this.loading
    if (!force && this.state.course && Date.now() - this.at < freshFor) return Promise.resolve(true)
    this.set({ loading: true, error: '' })
    this.loading = this.fetch().finally(() => { this.loading = undefined; this.set({ loading: false }) })
    return this.loading
  }

  private async fetch() {
    const before = this.state.enrollment
    try {
      const [{ course }, { enrollments }] = await Promise.all([
        this.api<{ course: Full }>(`courses/${this.id}/full`),
        this.api<{ enrollments: Enrollment[] }>('me/enrollments')
      ])
      this.at = Date.now()
      // An answer that a save has overtaken is older than what is shown.
      const latest = this.state.enrollment === before ? enrollments.find(e => e.courseId === this.id) : undefined
      this.set({ course, closed: false, enrollment: latest ?? this.state.enrollment })
      return true
    } catch (e) {
      const { status, message } = e as Failure
      this.set({ closed: status === 403 || status === 404, ...(this.state.course ? {} : { error: message }) })
      return false
    }
  }

  /** Passing an assessment, or buying a refunded course again, changes the enrollment without going through here. */
  renew = async () => {
    if (!this.state.course || this.loading || this.saving) return
    const before = this.state.enrollment
    try {
      const { enrollments } = await this.api<{ enrollments: Enrollment[] }>('me/enrollments')
      const enrollment = enrollments.find(e => e.courseId === this.id)
      // An answer that a save has overtaken is older than what is shown.
      if (enrollment && !this.saving && this.state.enrollment === before) this.set({ enrollment, closed: false })
    } catch { /* What is on screen stays. */ }
  }

  open = (lesson: string) => {
    if (this.place === lesson || (!this.place && this.state.enrollment?.currentLessonId === lesson)) return
    this.place = lesson
    void this.save()
  }

  complete = (lesson: string) => {
    this.pending.add(lesson)
    this.set({})
    void this.keep()
    void this.save()
  }

  /** The server adds these lessons to the ones it already has, so only new ones are sent. */
  save = (): Promise<void> => {
    this.saving ??= this.flush().finally(() => { this.saving = undefined })
    return this.saving
  }

  /** Lessons that the server does not have yet. */
  get waiting() { return this.pending.size > 0 }

  /** For tries that the student did not ask for. After a refusal they wait 1, 2, 4… minutes, up to an hour. */
  retry = (): Promise<void> => Date.now() < this.retryAt ? Promise.resolve() : this.save()

  private async flush() {
    if (this.restoring) await this.restoring
    let refetched = false
    while (this.pending.size || this.place) {
      const done = [...this.pending]
      const place = this.place
      try {
        const { enrollment } = await this.api<{ enrollment: Enrollment }>(`me/enrollments/${this.id}`, {
          completedLessons: done, ...(place ? { currentLessonId: place } : {})
        }, 'PATCH')
        done.forEach(lesson => this.pending.delete(lesson))
        if (this.place === place) this.place = undefined
        if (done.length) void this.keep()
        this.failures = this.retryAt = 0
        this.set({ enrollment, unsaved: '', closed: false })
      } catch (e) {
        const { status, message } = e as Failure
        // 422: the instructor changed the course. Forget lessons it no longer has and try once more.
        if (status === 422 && !refetched) {
          refetched = true
          const loaded = await this.load(true)
          if (!loaded && this.state.closed) {
            this.pending.clear()
            this.place = undefined
            void this.keep()
            this.set({ unsaved: '' })
            return
          }
          if (!loaded) { this.failed(status, message); return }
          const known = new Set(this.lessons().map(lesson => lesson.id))
          this.pending.forEach(lesson => { if (!known.has(lesson)) this.pending.delete(lesson) })
          if (this.place && !known.has(this.place)) this.place = undefined
          void this.keep()
          this.set({ unsaved: '' })
          continue
        }
        this.failed(status, message)
        return
      }
    }
  }

  private failed(status: number | undefined, message: string) {
    // Without a connection nothing reaches the server, and it should hear as soon as there is one.
    if (status) this.retryAt = Date.now() + Math.min(60, 2 ** this.failures++) * minute
    this.set({ unsaved: message })
  }
}

const sessions = new WeakMap<Client, Map<string, StudySession>>()
const stores = new WeakMap<Client, ProgressStore>()

/** Call this before the first course is opened with this client. */
export const keepProgress = (api: Client, store: ProgressStore) => { stores.set(api, store) }

/** Sends what is waiting, also for courses that have not been opened since the app started. */
export async function sendProgress(api: Client, now = false) {
  const stored = await stores.get(api)?.courses().catch(() => []) ?? []
  // A phone that could not store a lesson still has it here.
  const open = [...sessions.get(api) ?? []].filter(([, study]) => study.waiting).map(([id]) => id)
  await Promise.all([...new Set([...stored, ...open])].map(id => now ? studySession(api, id).save() : studySession(api, id).retry()))
}

/** Before signing out: sends what is waiting, and tells whether something is left. A slow connection does not hold it up. */
export async function unsentProgress(api: Client, patience = 8000) {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([sendProgress(api, true), new Promise(resolve => { timer = setTimeout(resolve, patience) })])
  clearTimeout(timer)
  return [...sessions.get(api)?.values() ?? []].some(study => study.waiting)
}

/** Kept per signed-in client, so another account never sees them. */
export function studySession(api: Client, id: string) {
  const mine = sessions.get(api) ?? new Map<string, StudySession>()
  sessions.set(api, mine)
  const found = mine.get(id) ?? new StudySession(api, id, stores.get(api))
  mine.set(id, found)
  return found
}
