/** AsyncStorage, or a stand-in for it in the tests. */
export type Storage = {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<unknown>
  removeItem: (key: string) => Promise<unknown>
}

/** Finished lessons that the server does not have yet, for one student. They outlive the app until they are sent. */
export class ProgressStore {
  private storage: Storage
  private key: string
  private closed = false
  private last: Promise<unknown> = Promise.resolve()

  constructor(storage: Storage, userId: string) {
    this.storage = storage
    this.key = `hama.progress.${userId}`
  }

  /** One job at a time, so that two courses saved together do not overwrite each other. */
  private inOrder<T>(job: () => Promise<T>) {
    const result = this.last.then(job)
    this.last = result.catch(() => {})
    return result
  }
  private async all(): Promise<Record<string, string[]>> {
    const saved = await this.storage.getItem(this.key)
    let value: unknown
    try { value = JSON.parse(saved ?? '{}') } catch { /* Unreadable, so start again. */ }
    if (!value || typeof value !== 'object') return {}
    return Object.fromEntries(Object.entries(value).flatMap(([course, lessons]) =>
      Array.isArray(lessons) ? [[course, lessons.filter(lesson => typeof lesson === 'string')]] : []))
  }

  read = (course: string) => this.inOrder(async () => (await this.all())[course] ?? [])
  /** The courses that have something to send. */
  courses = () => this.inOrder(async () => Object.keys(await this.all()))
  write = (course: string, lessons: string[]) => this.inOrder(async () => {
    if (this.closed) return
    const { [course]: _, ...rest } = await this.all()
    const next = lessons.length ? { ...rest, [course]: lessons } : rest
    if (Object.keys(next).length) await this.storage.setItem(this.key, JSON.stringify(next))
    else await this.storage.removeItem(this.key)
  })
  /** After signing out. A save that finishes later must not bring anything back. */
  clear = () => {
    this.closed = true
    return this.inOrder(() => this.storage.removeItem(this.key))
  }
}
