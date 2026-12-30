import { useSyncExternalStore } from 'react'
import { Appearance } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

export type ThemeMode = 'light' | 'dark'

export const themeKey = 'hama.theme'

export const palettes = {
  light: {
    green: '#245C46',
    onPrimary: '#FFFFFF',
    page: '#F7F8F5',
    card: '#FFFFFF',
    border: '#E1E7E0',
    hero: '#233A2E',
    title: '#233A2E',
    text: '#455F52',
    muted: '#5A6B62',
    error: '#A23F38',
    secondary: '#E5EFE5',
    inputBorder: '#7E9184',
    placeholder: '#617267',
    tabBar: '#FFFFFF',
    tabInactive: '#607168',
    reading: '#2B3F33',
    notice: '#E5EFE5',
    foot: '#FFFFFF',
    messageMine: '#E5EFE5'
  },
  dark: {
    green: '#6FD3A0',
    onPrimary: '#06140E',
    page: '#0B1210',
    card: '#121B17',
    border: '#24352D',
    hero: '#F0F5F1',
    title: '#E6EFE9',
    text: '#C7D5CC',
    muted: '#93A79A',
    error: '#F08A80',
    secondary: '#1B2C23',
    inputBorder: '#4A6254',
    placeholder: '#7F9488',
    tabBar: '#121B17',
    tabInactive: '#8EA297',
    reading: '#DCE8E0',
    notice: '#1B2C23',
    foot: '#121B17',
    messageMine: '#1B2C23'
  }
} as const

export type Palette = { [K in keyof typeof palettes.light]: string }

let mode: ThemeMode = 'light'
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
  setThemeMode(Appearance.getColorScheme() === 'dark' ? 'dark' : 'light', false)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useTheme() {
  const theme = useSyncExternalStore<ThemeMode>(subscribe, currentTheme, () => 'light')
  return {
    theme,
    dark: theme === 'dark',
    palette: palettes[theme] as Palette,
    toggle: () => setThemeMode(theme === 'dark' ? 'light' : 'dark')
  }
}
