import React, { useMemo, useState } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import Ionicons from '@expo/vector-icons/Ionicons'
import { coverSource } from './media'

const looks = [
  [/design|\bui\b|\bux\b|graphic/i, 'color-palette-outline', '#5B4A86'],
  [/robot|electronic|hardware/i, 'hardware-chip-outline', '#7A4A2B'],
  [/hausa|language|english/i, 'chatbubbles-outline', '#7B3F55'],
  [/security|cyber|cloud/i, 'shield-checkmark-outline', '#374A5E'],
  [/data|\bai\b|machine/i, 'analytics-outline', '#4C6130'],
  [/software|web|program|develop|code/i, 'code-slash-outline', '#2F5D7C'],
  [/business|market|finance/i, 'briefcase-outline', '#6B5420'],
  [/./, 'school-outline', '#245C46']
] as const

/** The uploaded cover, or a branded block when there is none or it cannot be drawn. */
export function CourseCover({ course, compact }: { course: { title?: string; thumbnail?: string | null; categoryName?: string }; compact?: boolean }) {
  const source = useMemo(() => coverSource(course.thumbnail), [course.thumbnail])
  const [failed, setFailed] = useState('')
  const [, icon, tint] = looks.find(([pattern]) => pattern.test(course.categoryName || 'course')) ?? looks[looks.length - 1]
  const initials = (course.title ?? '').split(/\s+/).filter(word => /^[\p{L}\p{N}]/u.test(word)).slice(0, 2).map(word => [...word][0].toUpperCase()).join('')
  const placeholder = <View style={styles.placeholder}>
    <Ionicons name={icon} size={compact ? 18 : 34} color="white" />
    <Text style={[styles.initials, compact && { fontSize: 13 }]}>{initials}</Text>
  </View>
  return <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={[styles.frame, compact && styles.compact, { backgroundColor: tint }]}>
    {/* Stays underneath the picture, so there is never an empty box while it loads. */}
    {source.kind !== 'svg' && placeholder}
    {source.kind === 'image' && failed !== source.uri && <Image source={{ uri: source.uri }} resizeMode="cover"
      style={StyleSheet.absoluteFill} onError={() => setFailed(source.uri)} />}
    {source.kind === 'svg' && <SvgXml xml={source.xml} width="100%" height="100%" preserveAspectRatio="xMidYMid slice"
      onError={() => {}} fallback={placeholder} />}
  </View>
}

const styles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, borderRadius: 10, overflow: 'hidden' },
  compact: { width: 96 },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  initials: { color: 'white', fontSize: 24, fontWeight: '800' }
})
