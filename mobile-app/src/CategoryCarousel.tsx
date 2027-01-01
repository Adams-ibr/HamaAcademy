import React, { useContext, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { t } from './i18n'
import { categoryImage } from './categoryImages'
import { Active, s } from './ui'
import { useTheme } from './theme'

export type Category = {
  id: string
  name: string
  slug: string
  description?: string
  courseCount?: number
}

export function CategoryCarousel({ categories, onOpen }: { categories: Category[]; onOpen: (slug: string) => void }) {
  const { palette } = useTheme()
  const { width } = useWindowDimensions()
  const cardWidth = Math.min(width - 64, 360)
  const gap = 12
  const interval = cardWidth + gap
  const list = useRef<ScrollView>(null)
  const visible = useContext(Active)
  const [active, setActive] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hold, setHold] = useState(false)
  const [focused, setFocused] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(false)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const count = categories.length

  useEffect(() => {
    let mounted = true
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReduceMotion(value) }).catch(() => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    return () => { mounted = false; sub.remove() }
  }, [])

  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current) }, [])

  useEffect(() => {
    if (active >= count) setActive(0)
  }, [active, count])

  const pause = (delay = 8000) => {
    setHold(true)
    if (holdTimer.current) clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => setHold(false), delay)
  }

  useEffect(() => {
    if (count < 2 || dragging || hold || focused || reduceMotion || !visible) return
    const timer = setInterval(() => {
      const next = (active + 1) % count
      setActive(next)
      list.current?.scrollTo({ x: next * interval, animated: true })
    }, 5000)
    return () => clearInterval(timer)
  }, [active, count, dragging, focused, hold, interval, reduceMotion, visible])

  const goTo = (index: number) => {
    pause()
    const next = (index + count) % count
    setActive(next)
    list.current?.scrollTo({ x: next * interval, animated: !reduceMotion })
  }

  const settle = (x: number) => {
    const next = Math.max(0, Math.min(count - 1, Math.round(x / interval)))
    setActive(next)
  }

  if (!count) return null

  return (
    <View style={{ gap: 12 }}>
      <ScrollView
        ref={list}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 4 }}
        onTouchStart={() => pause()}
        onScrollBeginDrag={() => { setDragging(true); pause(15000) }}
        onScrollEndDrag={event => { settle(event.nativeEvent.contentOffset.x); pause() }}
        onMomentumScrollEnd={event => { setDragging(false); settle(event.nativeEvent.contentOffset.x); pause() }}
        scrollEventThrottle={16}
      >
        {categories.map((category, index) => {
          const image = categoryImage(category)
          return (
            <Pressable
              key={category.id}
              accessibilityRole="button"
              accessibilityLabel={[category.name, category.courseCount != null ? t('courses.count', { count: category.courseCount }) : ''].filter(Boolean).join(', ')}
              onPress={() => onOpen(category.slug)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              style={({ pressed }) => [styles.card, { width: cardWidth, marginRight: index === count - 1 ? 0 : gap, backgroundColor: palette.card, borderColor: palette.border, opacity: pressed ? 0.9 : 1 }]}
            >
              {image ? <Image source={image} resizeMode="cover" style={StyleSheet.absoluteFill} /> :
                <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.secondary, alignItems: 'center', justifyContent: 'center' }]}>
                  <Ionicons name="school-outline" size={44} color={palette.green} />
                </View>}
              <View style={[StyleSheet.absoluteFill, styles.overlay]} />
              <View style={styles.topRow}>
                <View style={styles.indexBadge}>
                  <Text style={styles.indexText}>{String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}</Text>
                </View>
                {category.courseCount != null && <View style={styles.countBadge}>
                  <Text style={styles.countText}>{t('courses.count', { count: category.courseCount })}</Text>
                </View>}
              </View>
              <View style={styles.content}>
                <Text style={styles.name} numberOfLines={2}>{category.name}</Text>
                {!!category.description && <Text style={styles.description} numberOfLines={2}>{category.description}</Text>}
                <View style={styles.openRow}>
                  <Text style={styles.openText}>{t('courses.view')}</Text>
                  <Ionicons name="chevron-forward" size={16} color="white" />
                </View>
              </View>
            </Pressable>
          )
        })}
      </ScrollView>

      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('courses.previousCategory')}
          onPress={() => goTo(active - 1)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          style={({ pressed }) => [styles.arrowHit, { opacity: pressed ? 0.6 : 1 }]}>
          <View style={[styles.arrow, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Ionicons name="chevron-back" size={18} color={palette.green} />
          </View>
        </Pressable>
        <View style={styles.dots}>
          {categories.map((category, index) => (
            <Pressable key={category.id} accessibilityRole="button" hitSlop={{ top: 20, bottom: 20, left: 20, right: 20 }}
              accessibilityLabel={t('courses.categoryPosition', { index: index + 1, count, name: category.name })}
              accessibilityState={{ selected: index === active }} onPress={() => goTo(index)}
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              style={[styles.dot, { backgroundColor: index === active ? palette.green : palette.border, width: index === active ? 22 : 7 }]} />
          ))}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('courses.nextCategory')}
          onPress={() => goTo(active + 1)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          style={({ pressed }) => [styles.arrowHit, { opacity: pressed ? 0.6 : 1 }]}>
          <View style={[styles.arrow, { backgroundColor: palette.card, borderColor: palette.border }]}>
            <Ionicons name="chevron-forward" size={18} color={palette.green} />
          </View>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { height: 220, borderRadius: 18, overflow: 'hidden', borderWidth: 1, justifyContent: 'space-between' },
  overlay: { backgroundColor: 'rgba(5, 18, 12, 0.48)' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14 },
  indexBadge: { borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.38)', paddingHorizontal: 10, paddingVertical: 5 },
  indexText: { color: 'white', fontSize: 11, fontWeight: '800' },
  countBadge: { borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 10, paddingVertical: 5 },
  countText: { color: 'white', fontSize: 11, fontWeight: '700' },
  content: { padding: 16, gap: 4 },
  name: { color: 'white', fontSize: 24, fontWeight: '800', lineHeight: 29 },
  description: { color: 'rgba(255,255,255,0.82)', fontSize: 13, lineHeight: 18 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4 },
  openText: { color: 'white', fontSize: 13, fontWeight: '700' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  arrowHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrow: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  dot: { height: 7, borderRadius: 999 }
})
