import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Keyboard, Linking, Platform, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import type { Client } from './api'
import { t } from './i18n'
import { isExternal, isSafeRedirect } from './media'
import { currentTheme, palettes, useTheme, type Palette } from './theme'

/** False for a screen that is kept underneath another one. */
export const Active = createContext(true)

export function useResource<T>(api: Client, path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const loading = useRef(false)
  /** With `fail`, an error goes to the form that sent the body, and not to the top of the screen. */
  const load = useCallback(async (body?: object, fail?: (message: string) => void) => {
    const version = ++sequence.current
    loading.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api<T>(path, body)
      if (version !== sequence.current) return false
      setData(result)
      return true
    } catch (e) {
      if (version === sequence.current) (fail ?? setError)((e as Error).message)
      return false
    } finally {
      if (version === sequence.current) { loading.current = false; setBusy(false) }
    }
  }, [api, path])
  /** Updates what is shown without a spinner, and never gets in the way of something the user sent. */
  const refresh = useCallback(async () => {
    if (loading.current) return
    const version = ++sequence.current
    try {
      const result = await api<T>(path)
      if (version === sequence.current) { setData(result); setError('') }
    } catch { /* What is on screen stays. */ }
  }, [api, path])
  useEffect(() => {
    setData(undefined)
    void load()
    return () => { sequence.current++ }
  }, [load])
  const active = useContext(Active)
  const shown = useRef(active)
  useEffect(() => {
    if (active && !shown.current) void refresh()
    shown.current = active
  }, [active, refresh])
  return { data, busy, error, load, refresh }
}

export type Guard = { title: string; message: string; leave: string; stay: string }
/** What App asks before anything takes the student away from the current screen. */
export const LeaveGuard = createContext<{ current: Guard | null }>({ current: null })
export function useLeaveGuard(guard: Guard | false) {
  const holder = useContext(LeaveGuard)
  // A screen kept underneath another one asks again once it is back on top.
  const active = useContext(Active)
  const title = guard ? guard.title : undefined
  const message = guard ? guard.message : undefined
  const leave = guard ? guard.leave : undefined
  const stay = guard ? guard.stay : undefined
  useEffect(() => {
    if (!title || !active) return
    holder.current = { title, message: message ?? '', leave: leave ?? '', stay: stay ?? '' }
    return () => { holder.current = null }
  }, [holder, active, title, message, leave, stay])
}

/** Opens a link in the phone's own browser, mail or dialler app. */
export async function openExternal(url: string) {
  if (!isExternal(url)) return
  try { await Linking.openURL(url) } catch { Alert.alert(t('common.cannotOpen'), undefined, [{ text: t('common.close') }]) }
}

/** Opens bank apps and Android intent links, and reports anything that cannot be opened safely. */
export async function openSafeLink(url: string) {
  if (!isSafeRedirect(url)) {
    Alert.alert(t('common.cannotOpen'), undefined, [{ text: t('common.close') }])
    return false
  }
  try { await Linking.openURL(url); return true } catch { Alert.alert(t('common.cannotOpen'), undefined, [{ text: t('common.close') }]); return false }
}

export function Button({ label, onPress, secondary, disabled, selected }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean
  /** For one of several choices. */
  selected?: boolean
}) {
  const { palette } = useTheme()
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.button, secondary && s.secondary, { opacity: disabled || pressed ? 0.55 : 1 }]}>
    <Text style={[s.action, secondary && { color: palette.green }]}>{label}</Text>
  </Pressable>
}

type FieldProps = TextInputProps & {
  label: string; hint?: string; error?: string; ref?: React.Ref<TextInput>
  /** Hides the text and adds a show button. */
  password?: boolean
}

export function Field({ label, hint, error, password, style, ...input }: FieldProps) {
  const [visible, show] = useState(false)
  const { palette } = useTheme()
  return <View style={{ gap: 5 }}>
    <Text style={s.label}>{label}</Text>
    <View style={[s.input, !!error && { borderColor: palette.error }]}>
      <TextInput accessibilityLabel={label} accessibilityHint={error || hint} placeholderTextColor={palette.placeholder} {...input}
        secureTextEntry={password && !visible}
        style={[s.entry, input.multiline && { minHeight: 90, textAlignVertical: 'top' }, style]} />
      {password && <Pressable accessibilityRole="button" accessibilityLabel={t(visible ? 'common.hidePassword' : 'common.showPassword')}
        style={s.icon} onPress={() => show(!visible)}><Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={palette.green} /></Pressable>}
    </View>
    {!!(error || hint) && <Text accessibilityLiveRegion={error ? 'polite' : 'none'} style={error ? s.error : s.muted}>{error || hint}</Text>}
  </View>
}

export function Status({ resource }: { resource: { busy: boolean; error: string; load: () => Promise<boolean> } }) {
  const { palette } = useTheme()
  if (resource.busy) return <ActivityIndicator color={palette.green} />
  if (!resource.error) return null
  return <View style={s.card} accessibilityLiveRegion="polite"><Text style={s.title}>{t('common.loadFailed')}</Text><Text style={s.error}>{resource.error}</Text>
    <Button label={t('common.retry')} secondary onPress={() => resource.load()} /></View>
}

/** Why something was not sent, next to its button. */
export function Failed({ error }: { error: string }) {
  return error ? <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text> : null
}

/** Loaded, and there is nothing in it. Status covers what could not be loaded. */
export function Empty({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  return <View style={s.card}><Text style={s.title}>{title}</Text>{!!text && <Text style={s.text}>{text}</Text>}{children}</View>
}

/**
 * Keeps the app above the keyboard and clear of the system bars. On Android plugins/window.cjs makes room for the
 * keyboard. Elsewhere the covered height is measured. Must fill the window: the keyboard reports window coordinates.
 */
export function Frame({ children }: { children: (keyboard: boolean) => React.ReactNode }) {
  const insets = useSafeAreaInsets()
  const [height, setHeight] = useState(0)
  const [keyboard, setKeyboard] = useState<number>()
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', event => setKeyboard(event.endCoordinates.screenY))
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(undefined))
    return () => { shown.remove(); hidden.remove() }
  }, [])
  const covered = Platform.OS === 'android' || keyboard === undefined || !height ? 0 : Math.max(0, height - keyboard)
  return <View onLayout={event => setHeight(event.nativeEvent.layout.height)} style={[s.page, {
    paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: Math.max(covered, insets.bottom)
  }]}>{children(keyboard !== undefined)}</View>
}

function createStyles(p: Palette) {
  return StyleSheet.create({
    page: { flex: 1, backgroundColor: p.page },
    body: { padding: 18, gap: 14, paddingBottom: 40 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    hero: { fontSize: 28, lineHeight: 35, fontWeight: '800', color: p.hero },
    title: { fontSize: 18, fontWeight: '700', color: p.title },
    text: { fontSize: 15, lineHeight: 22, color: p.text },
    price: { fontSize: 17, fontWeight: '800', color: p.green },
    muted: { fontSize: 13, lineHeight: 19, color: p.muted },
    error: { color: p.error, fontSize: 15 },
    card: { padding: 16, backgroundColor: p.card, borderWidth: 1, borderColor: p.border, borderRadius: 16, gap: 10 },
    button: { borderRadius: 12, minHeight: 48, flexShrink: 1, padding: 12, backgroundColor: p.green, justifyContent: 'center' },
    secondary: { backgroundColor: p.secondary },
    action: { fontWeight: '700', color: p.onPrimary, textAlign: 'center', fontSize: 15 },
    label: { fontSize: 14, fontWeight: '700', color: p.title },
    input: { flexDirection: 'row', borderColor: p.inputBorder, backgroundColor: p.card, borderWidth: 1, borderRadius: 11 },
    entry: { flex: 1, minHeight: 48, padding: 12, fontSize: 16, color: p.title },
    icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    reading: { fontSize: 16, lineHeight: 26, color: p.reading },
    notice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 18, backgroundColor: p.notice },
    foot: { padding: 12, gap: 8, backgroundColor: p.foot, borderTopWidth: 1, borderColor: p.border }
  })
}

const lightStyles = createStyles(palettes.light)
const darkStyles = createStyles(palettes.dark)
type Styles = typeof lightStyles
export const s = {} as Styles
for (const key of Object.keys(lightStyles) as (keyof Styles)[]) {
  Object.defineProperty(s, key, {
    get: () => (currentTheme() === 'dark' ? darkStyles : lightStyles)[key],
    enumerable: true
  })
}
