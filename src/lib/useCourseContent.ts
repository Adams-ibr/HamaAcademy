import { useCallback, useEffect, useState } from 'react'
import { getStoredToken, studentApi } from './api/auth'
import type { Course, Lesson } from './types'

/** Loads a course with its lessons. `error` stays set until `retry` is called. */
export function useCourseContent(courseId?: string) {
  const [state, setState] = useState<{ courseId?: string; course?: Course; error?: boolean }>({})
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!courseId) return
    let cancelled = false
    setState({})
    studentApi.getCourseFull(getStoredToken(), courseId)
      .then(({ course: full }) => {
        if (cancelled) return
        setState({
          courseId,
          course: {
            ...full,
            price: full.price ?? 0,
            discountPrice: full.discountPrice,
            rating: full.rating ?? 0,
            reviewCount: full.reviewCount ?? 0,
            studentCount: full.studentCount ?? 0,
            duration: full.duration ?? 0,
            level: full.level as Course['level'],
            language: full.language ?? 'en',
            lastUpdated: full.lastUpdated ?? '',
            hasCertificate: full.hasCertificate ?? false,
            isFeatured: full.isFeatured ?? false,
            isTrending: full.isTrending ?? false,
            isNew: full.isNew ?? false,
            status: full.status ?? 'published',
            objectives: (full.objectives ?? []).map((o) => ({ text: o })),
            requirements: (full.requirements ?? []).map((r) => ({ text: r })),
            sections: (full.sections ?? []).map((s) => ({
              id: s.id,
              title: s.title,
              lessons: (s.lessons ?? []).map((l) => ({
                id: l.id, title: l.title, type: l.type as Lesson['type'], duration: l.duration,
                content: l.content, videoUrl: l.videoUrl, resourceUrl: l.resourceUrl
              }))
            })),
            reviews: [],
            faqs: full.faqs ?? []
          } as unknown as Course
        })
      })
      .catch(() => { if (!cancelled) setState({ courseId, error: true }) })
    return () => { cancelled = true }
  }, [courseId, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const current = state.courseId === courseId ? state : {}
  return { course: current.course, error: current.error ?? false, retry }
}
