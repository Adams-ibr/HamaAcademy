import { en } from './locales/en.ts'
import { ha } from './locales/ha.ts'

export type Key = keyof typeof en
export type Language = 'ha' | 'en'
/** Each language is named in itself, so it can be found by someone who cannot read the other one. */
export const languages: { code: Language; name: string }[] = [{ code: 'ha', name: 'Hausa' }, { code: 'en', name: 'English' }]
export const languageKey = 'hama.language'

const words: Record<Language, Record<Key, string>> = { ha, en }
let current: Language = 'ha'
const listeners = new Set<() => void>()

export const language = () => current
export function setLanguage(next: Language) {
  current = next
  listeners.forEach(listener => listener())
}
export const subscribeLanguage = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The student's own choice, then an English phone, then Hausa. */
export function pickLanguage(saved?: string | null, device?: string): Language {
  if (saved === 'ha' || saved === 'en') return saved
  return /^en\b/i.test(device ?? '') ? 'en' : 'ha'
}

type Names<Text> = Text extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never
type Params<K extends Key> = [Names<typeof en[K]>] extends [never] ? [] : [Record<Names<typeof en[K]>, string | number>]

/** The wording in the current language. Call it while rendering, so that a change of language shows. */
export function t<K extends Key>(key: K, ...[params]: Params<K>): string {
  const values = params as Record<string, string | number> | undefined
  return words[current][key].replace(/\{(\w+)\}/g, (whole, name) => values && Object.hasOwn(values, name) ? String(values[name]) : whole)
}

/** For a word from the server, such as a role. One the app does not know is shown as it came. */
export function known(group: 'level' | 'role' | 'order', word?: string) {
  const key = `${group}.${word?.toLowerCase()}`
  return Object.hasOwn(en, key) ? words[current][key as Key] : word ?? ''
}

const locale = () => current === 'ha' ? 'ha-NG' : 'en-NG'
export const date = (value: string | Date, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(value).toLocaleDateString(locale(), options)
export const dateTime = (value: string | Date) => new Date(value).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
