import { useEffect, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'hama.theme'
const listeners = new Set<() => void>()

function readTheme(): Theme {
  if (typeof document !== 'undefined') {
    const value = document.documentElement.dataset.theme
    if (value === 'dark' || value === 'light') return value
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    /* ignore */
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

let current: Theme = readTheme()

function apply(next: Theme) {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = next
  document.documentElement.style.colorScheme = next
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#080b12' : '#faf9f7')
}

function subscribe(callback: () => void) {
  listeners.add(callback)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY || (event.newValue !== 'dark' && event.newValue !== 'light')) return
    current = event.newValue
    apply(current)
    callback()
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(callback)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

export function setTheme(next: Theme) {
  current = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* ignore */
  }
  apply(next)
  listeners.forEach((listener) => listener())
}

export function useTheme() {
  const theme = useSyncExternalStore<Theme>(subscribe, () => current, () => 'light')
  useEffect(() => { apply(theme) }, [theme])
  return { theme, dark: theme === 'dark', toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') }
}
