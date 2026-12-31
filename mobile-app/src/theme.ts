import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

export type ThemeMode = 'light' | 'dark'

export const themeKey = 'hama.theme'

export const palettes = {
  light: {
    green: '#007A4E',
    onPrimary: '#FFFFFF',
    page: '#F2EDDF',
    card: '#FFFCF4',
    border: '#D8D2C1',
    hero: '#0F2D23',
    title: '#0F2D23',
    text: '#355245',
    muted: '#4A6054',
    error: '#A23F38',
    secondary: '#E5F2EA',
    inputBorder: '#748C7E',
    placeholder: '#64796D',
    tabBar: '#FFFCF4',
    tabInactive: '#526B5E',
    reading: '#1F3A2E',
    notice: '#E5F2EA',
    foot: '#FFFCF4',
    messageMine: '#E5F2EA'
  },
  dark: {
    green: '#6FD3A0',
    onPrimary: '#062016',
    page: '#07120E',
    card: '#0D1D17',
    border: '#253D33',
    hero: '#F5F8F4',
    title: '#EDF5F0',
    text: '#C7D8CE',
    muted: '#9FB2A9',
    error: '#F08A80',
    secondary: '#123025',
    inputBorder: '#4A6A59',
    placeholder: '#7F9A8B',
    tabBar: '#0D1D17',
    tabInactive: '#8FA79A',
    reading: '#DCE8E0',
    notice: '#123025',
    foot: '#0D1D17',
    messageMine: '#123025'
  }
} as const

export type Palette = { [K in keyof typeof palettes.light]: string }

let mode: ThemeMode = 'dark'
const listeners = new Set<() => void>()

export const currentTheme = () => mode
export const currentPalette = (): Palette => palettes[mode] as Palette

export function setThemeMode(next: ThemeMode, persist = true) {
  if (mode === next) return
  mode = next
  if (persist) AsyncStorage.setItem(themeKey, next).catch(() => {})
  listeners.forEach((listener) => listener())
}

export async function loadStoredTheme() {
  try {
    const saved = await AsyncStorage.getItem(themeKey)
    if (saved === 'light' || saved === 'dark') {
      setThemeMode(saved, false)
      return
    }
  } catch {
    /* ignore */
  }
  setThemeMode('dark', false)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useTheme() {
  const theme = useSyncExternalStore<ThemeMode>(subscribe, currentTheme, () => 'dark')
  return {
    theme,
    dark: theme === 'dark',
    palette: palettes[theme] as Palette,
    toggle: () => setThemeMode(theme === 'dark' ? 'light' : 'dark')
  }
}
