import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native'
import type { Client } from './api'

export function useResource<T>(api: Client, path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const load = useCallback(async (body?: object) => {
    const version = ++sequence.current
    setBusy(true)
    setError('')
    try {
      const result = await api<T>(path, body)
      if (version !== sequence.current) return false
      setData(result)
      return true
    } catch (e) {
      if (version === sequence.current) setError((e as Error).message)
      return false
    } finally {
      if (version === sequence.current) setBusy(false)
    }
  }, [api, path])
  useEffect(() => {
    setData(undefined)
    void load()
    return () => { sequence.current++ }
  }, [load])
  return { data, busy, error, load }
}

export function Button({ label, onPress, secondary, disabled }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.button, secondary && s.secondary, { opacity: disabled || pressed ? 0.55 : 1 }]}>
    <Text style={[s.action, secondary && { color: green }]}>{label}</Text>
  </Pressable>
}

export function Field(props: TextInputProps) {
  return <TextInput accessibilityLabel={props.placeholder} placeholderTextColor="#617267" {...props}
    style={[s.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }]} />
}

export function Status({ resource }: { resource: { busy: boolean; error: string; load: () => Promise<boolean> } }) {
  if (resource.busy) return <ActivityIndicator color={green} />
  if (!resource.error) return null
  return <View><Text style={s.error}>{resource.error}</Text>
    <Button label="Refresh" secondary onPress={() => resource.load()} /></View>
}

export const green = '#245C46'
export const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F7F8F5' },
  body: { padding: 18, gap: 14, paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hero: { fontSize: 28, lineHeight: 35, fontWeight: '800', color: '#233A2E' },
  title: { fontSize: 18, fontWeight: '700', color: '#233A2E' },
  text: { fontSize: 15, lineHeight: 22, color: '#455F52' },
  muted: { fontSize: 13, lineHeight: 19, color: '#607168' },
  error: { color: '#A23F38', fontSize: 15 },
  card: { padding: 16, backgroundColor: 'white', borderWidth: 1, borderColor: '#E1E7E0', borderRadius: 16, gap: 10 },
  button: { borderRadius: 12, minHeight: 46, flexShrink: 1, padding: 12, backgroundColor: green, justifyContent: 'center' },
  secondary: { backgroundColor: '#E5EFE5' },
  action: { fontWeight: '700', color: 'white', textAlign: 'center', fontSize: 15 },
  input: { borderColor: '#CCD9CE', color: '#233A2E', backgroundColor: 'white', borderWidth: 1, borderRadius: 11, padding: 12, minHeight: 48 }
})
