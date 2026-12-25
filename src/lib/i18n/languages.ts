export interface Language {
  code: string
  label: string
  flag: string
}

export const LANGUAGES: Language[] = [
  { code: 'ha', label: 'Hausa', flag: '🇳🇬' },
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'pcm', label: 'Pidgin', flag: '🇳🇬' },
  { code: 'yo', label: 'Yorùbá', flag: '🇳🇬' },
  { code: 'ig', label: 'Igbo', flag: '🇳🇬' }
]

export const DEFAULT_LANGUAGE = 'ha'

const COURSE_LANGUAGE_NAMES: [string, string][] = [['english', 'en'], ['hausa', 'ha'], ['pidgin', 'pcm'], ['yoruba', 'yo'], ['igbo', 'ig']]

/** The locale for a course's free-text language, e.g. "Yorùbá" is "yo". English when it is not one of ours. */
export function courseLanguageCode(language: string | undefined): string {
  const name = (language ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
  if (LANGUAGES.some((l) => l.code === name)) return name
  const [first] = COURSE_LANGUAGE_NAMES
    .map(([word, code]) => ({ at: name.indexOf(word), code }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at)
  return first?.code ?? 'en'
}
