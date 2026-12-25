import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../errorMessage'
import { getStoredToken } from './auth'
import { apiFetch, isPublicCatalogue } from './client'

export interface SavedCourse {
  id: string; slug: string; title: string; thumbnail?: string; price: number; discountPrice?: number
  instructorName: string; level: string; rating: number; reviewCount: number
}
export interface Lists { cart: SavedCourse[]; wishlist: SavedCourse[] }
export interface Mail {
  contacts: { id: string; name: string; title: string; unread: number; last?: string; at?: string }[]
  messages: { id: string; fromId: string; text: string; createdAt: string }[]
}
export interface Assignment {
  id: string; courseId: string; course: string; title: string; description: string
  deadline: string | null; points: number; status: string
  submissions: { id: string; name: string; text: string; link?: string; submittedAt: string; grade: number | null; feedback?: string }[]
}
export interface Forum {
  courses: { id: string; title: string }[]
  topics: {
    id: string; courseId: string; title: string; body: string; author: string; createdAt: string
    answers: { id: string; author: string; text: string; createdAt: string }[]
  }[]
}
export interface TeachingReport {
  students: { id: string; studentId: string; name: string; title: string; courseId: string; progress: number; status: string; enrolledAt: string }[]
  sales: { courseId: string; title: string; month: string; gross: number; earnings: number }[]
}
export interface Editorial {
  totals: { students: number; instructors: number; courses: number; certificates: number }
  plans: { id: string; name: string; description: string; price: number; period: string; highlight: boolean; features: string[] }[]
  paths: { id: string; title: string; description: string; level: string; career: string; courses: { course_id: string }[] }[]
  testimonials: { id: string; name: string; role: string; company: string; text: string; rating: number }[]
  posts: { id: string; slug: string; title: string; excerpt: string; category: string; author: string; authorTitle: string; date: string; readTime: number; thumbnail: string; content: string[] }[]
}

export function learningRequest<T>(path: string, body?: object) {
  const url = `/api/auth/${path}`
  const token = !body && isPublicCatalogue(url) ? null : getStoredToken()
  return apiFetch<T>(url, { token, method: body ? 'POST' : 'GET', body })
}

// Discard responses for the previous account, selected conversation, or an older refresh.
export function useLearning<T>(path: string, interval = 0) {
  const [result, setResult] = useState<{ path: string; data: T }>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const sequence = useRef(0)
  const request = useCallback(async (body?: object) => {
    const version = ++sequence.current
    const token = getStoredToken()
    if (body) setSaving(true)
    try {
      const data = await learningRequest<T>(path, body)
      if (version !== sequence.current || token !== getStoredToken()) return false
      setResult({ path, data })
      setError('')
      return true
    } catch (err) {
      if (version === sequence.current) setError(errorMessage(err))
      return false
    } finally {
      if (body) setSaving(false)
    }
  }, [path])
  useEffect(() => {
    setError('')
    void request()
    return () => { sequence.current++ }
  }, [request])
  useEffect(() => {
    if (!interval || saving) return
    const timer = window.setInterval(() => { if (!document.hidden) void request() }, interval)
    return () => clearInterval(timer)
  }, [interval, saving, request])
  return { data: result?.path === path ? result.data : undefined, error, saving, request }
}
