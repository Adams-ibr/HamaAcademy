import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { learningRequest, type Lists, type Mail, type SavedCourse } from './api/learning'
import type { AuthUser, Enrollment, Notification, Order, Certificate } from './types'
import { uid } from './utils'
import { ApiError } from './api/client'
import { authApi, getStoredToken, storeToken, clearStoredToken, studentApi } from './api/auth'
import type { StudentEnrollment, StudentOrder, UserPreferences } from './api/auth'

interface Toast {
  id: string
  title: string
  message?: string
  kind: 'success' | 'error' | 'info'
}

export interface CartCourse {
  id: string
  title: string
  thumbnail?: string
  price: number
  discountPrice?: number
  instructorName?: string
  level?: string
}

interface AppState {
  authStatus: 'loading' | 'authenticated' | 'unauthenticated'
  currentUser: AuthUser | null
  savedCourses: SavedCourse[]
  enrollments: Enrollment[]
  wishlist: string[]
  cart: string[]
  cartCourses: Record<string, CartCourse>
  notifications: Notification[]
  unreadMsg: number
  setUnreadMsg: (count: number) => void
  orders: Order[]
  certificates: Certificate[]
  toasts: Toast[]
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string; user?: AuthUser }>
  register: (name: string, email: string, password: string, role: 'student' | 'instructor') => Promise<{ ok: boolean; error?: string; user?: AuthUser; pendingConfirmation?: boolean }>
  logout: () => Promise<void>
  forgotPassword: (email: string) => Promise<{ ok: boolean; error?: string }>
  resetPassword: (token: string, password: string) => Promise<{ ok: boolean; error?: string }>
  verifyEmail: (token: string) => Promise<{ ok: boolean; error?: string }>
  enroll: (courseId: string) => Promise<boolean>
  completeLesson: (courseId: string, lessonId: string) => Promise<boolean>
  setCurrentLesson: (courseId: string, lessonId: string) => void
  toggleWishlist: (courseId: string) => Promise<boolean>
  addToCart: (courseId: string) => Promise<boolean>
  removeFromCart: (courseId: string) => Promise<boolean>
  checkout: () => Promise<'completed' | 'redirected'>
  verifyCheckout: (reference: string) => Promise<{ ok: boolean; error?: string; enrollments?: StudentEnrollment[]; order?: StudentOrder }>
  markNotificationsRead: () => void
  toast: (title: string, message?: string, kind?: Toast['kind']) => void
  dismissToast: (id: string) => void
  updateProfile: (patch: Partial<AuthUser>) => Promise<{ ok: boolean; error?: string }>
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>
  deleteAccount: () => Promise<{ ok: boolean; error?: string }>
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<{ ok: boolean; error?: string }>
  changeEmail: (newEmail: string, password: string) => Promise<{ ok: boolean; error?: string }>
  uploadAvatar: (dataUrl: string) => Promise<{ ok: boolean; error?: string; avatar?: string }>
  revokeSessions: () => Promise<{ ok: boolean; error?: string }>
  refreshCertificates: () => Promise<void>
  resetAll: () => void
}

const Ctx = createContext<AppState | null>(null)

function getErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  return 'Something went wrong. Please try again.'
}

function normalizeUser(user: AuthUser): AuthUser {
  return {
    ...user,
    avatar: user.avatar ?? '',
    title: user.title ?? (user.role === 'instructor' ? 'Instructor' : 'Learner'),
    bio: user.bio ?? '',
    skills: user.skills ?? [],
    isActive: user.isActive ?? true,
    joinedAt: user.joinedAt ?? new Date().toISOString()
  }
}

function toEnrollment(e: StudentEnrollment): Enrollment {
  return {
    id: e.id,
    userId: e.userId,
    courseId: e.courseId,
    enrolledAt: e.enrolledAt,
    progress: e.progress,
    status: e.status,
    completedLessons: e.completedLessons,
    currentLessonId: e.currentLessonId,
    certificateIssued: e.certificateIssued,
    certificateId: e.certificateId,
    pricePaid: e.pricePaid,
    course: e.course
  }
}

function toOrder(o: { id: string; userId: string; total: number; status: string; paymentMethod: string; createdAt: string; items: { courseId: string; title: string; price: number }[] }): Order {
  return {
    id: o.id,
    userId: o.userId,
    items: o.items,
    total: o.total,
    status: (o.status === 'completed' || o.status === 'pending' || o.status === 'refunded' || o.status === 'failed') ? o.status : 'completed',
    date: o.createdAt,
    paymentMethod: o.paymentMethod
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [savedCourses, setSavedCourses] = useState<SavedCourse[]>([])
  const wishlist = savedCourses.map(c => c.id)
  const [unreadMsg, setUnreadMsg] = useState(0)
  const listQueue = useRef(Promise.resolve())
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [authStatus, setAuthStatus] = useState<'loading' | 'authenticated' | 'unauthenticated'>('loading')
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [cart, setCart] = useState<string[]>([])
  const [cartCourses, setCartCourses] = useState<Record<string, CartCourse>>({})
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [certificates, setCertificates] = useState<Certificate[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const timers = useRef<Record<string, number>>({})

  const dismissToast = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id))
  }, [])

  const toast = useCallback((title: string, message?: string, kind: Toast['kind'] = 'success') => {
    const id = uid('toast')
    setToasts((t) => [...t, { id, title, message, kind }])
    timers.current[id] = window.setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id))
      delete timers.current[id]
    }, 4500)
  }, [])

  useEffect(() => () => Object.values(timers.current).forEach((t) => clearTimeout(t)), [])

  const hydrateStudentData = useCallback(async (token: string) => {
    try {
      const [enRes, ordersRes, certsRes, notifRes] = await Promise.all([
        studentApi.listEnrollments(token),
        studentApi.listOrders(token),
        studentApi.listCertificates(token),
        studentApi.listNotifications(token)
      ])
      if (getStoredToken() !== token) return
      setEnrollments(enRes.enrollments.map(toEnrollment))
      setOrders(ordersRes.orders.map(toOrder))
      setCertificates(certsRes.certificates.map((c) => ({
        id: c.id,
        userId: c.userId,
        courseId: c.courseId,
        instructorId: c.instructorId,
        issuedAt: c.issuedAt,
        completionDate: c.completionDate,
        verificationCode: c.verificationCode,
        course: c.course
      })))
      setNotifications(notifRes.notifications.map((n) => ({
        id: n.id,
        userId: n.userId,
        type: n.type,
        title: n.title,
        message: n.message,
        read: n.read,
        createdAt: n.createdAt,
        link: n.link
      })))
    } catch {
      /* keep local fallback data when offline */
    }
  }, [])

  useEffect(() => {
    const token = getStoredToken()
    if (!token) {
      setAuthStatus('unauthenticated')
      return
    }
    let cancelled = false
    authApi.me(token)
      .then(({ user }) => {
        if (cancelled) return
        setCurrentUser(normalizeUser(user))
        setAuthStatus('authenticated')
        hydrateStudentData(token)
      })
      .catch((error) => {
        if (cancelled) return
        if (error instanceof ApiError && error.status === 401) clearStoredToken()
        setCurrentUser(null)
        setAuthStatus('unauthenticated')
      })
    return () => {
      cancelled = true
    }
  }, [hydrateStudentData])

  const login = useCallback(async (email: string, password: string) => {
    try {
      const { user, token } = await authApi.login({ email, password })
      storeToken(token)
      setCurrentUser(normalizeUser(user))
      setAuthStatus('authenticated')
      hydrateStudentData(token)
      return { ok: true, user: normalizeUser(user) }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [hydrateStudentData])

  const register = useCallback(async (name: string, email: string, password: string, role: 'student' | 'instructor') => {
    try {
      const { user, pendingConfirmation } = await authApi.register({ name, email, password, role })
      return { ok: true, user: normalizeUser(user), pendingConfirmation: !!pendingConfirmation }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [])

  const logout = useCallback(async () => {
    const token = getStoredToken()
    clearStoredToken()
    setCertificates([])
    setEnrollments([])
    setOrders([])
    setNotifications([])
    setCurrentUser(null)
    setAuthStatus('unauthenticated')
    if (token) {
      try {
        await authApi.logout(token)
      } catch {
        /* ignore */
      }
    }
  }, [])

  const forgotPassword = useCallback(async (email: string) => {
    try {
      await authApi.forgotPassword(email)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [])

  const resetPassword = useCallback(async (token: string, password: string) => {
    try {
      await authApi.resetPassword({ token, password })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [])

  const verifyEmail = useCallback(async (token: string) => {
    try {
      await authApi.verifyEmail(token)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [])

  const refreshCertificates = useCallback(async () => {
    const token = getStoredToken()
    if (!token) return
    try {
      const { certificates } = await studentApi.listCertificates(token)
      if (getStoredToken() === token) setCertificates(certificates)
    } catch (error) {
      toast('Could not refresh certificates', getErrorMessage(error), 'error')
    }
  }, [toast])

  const enroll = useCallback(async (courseId: string) => {
    const token = getStoredToken()
    if (!token || !currentUser) return false
    try {
      const { enrollment } = await studentApi.enroll(token, { courseId })
      if (getStoredToken() !== token) return false
      setEnrollments(rows => [...rows.filter(row => row.courseId !== courseId), toEnrollment(enrollment)])
      setCart(ids => ids.filter(id => id !== courseId))
      return true
    } catch (error) {
      toast('Enrollment failed', getErrorMessage(error), 'error')
      return false
    }
  }, [currentUser, toast])

  const completeLesson = useCallback(async (courseId: string, lessonId: string) => {
    const token = getStoredToken()
    if (!token || !currentUser) return false
    try {
      const { enrollment } = await studentApi.updateEnrollment(token, courseId, { completedLessons: [lessonId] })
      if (getStoredToken() !== token) return false
      setEnrollments(rows => rows.map(row => row.id === enrollment.id ? toEnrollment(enrollment) : row))
      if (enrollment.certificateIssued) await refreshCertificates()
      return true
    } catch (error) {
      toast('Progress was not saved', getErrorMessage(error), 'error')
      return false
    }
  }, [currentUser, refreshCertificates, toast])

  const setCurrentLesson = useCallback(async (courseId: string, lessonId: string) => {
    const userId = currentUser?.id
    const token = getStoredToken()
    if (!userId) return
    setEnrollments((e) => e.map((en) =>
      en.userId === userId && en.courseId === courseId ? { ...en, currentLessonId: lessonId } : en
    ))
    if (token) {
      try {
        await studentApi.updateEnrollment(token, courseId, { currentLessonId: lessonId })
      } catch {
        /* keep local state */
      }
    }
  }, [currentUser])

  // Serialize writes so a slower response cannot restore an already removed course.
  const syncLists = useCallback((body?: { list: 'wishlist' | 'cart'; courseId: string; add: boolean }) => {
    const token = getStoredToken()
    if (!token) {
      toast('Sign in to save courses', undefined, 'info')
      return Promise.resolve(false)
    }
    const job = listQueue.current.then(async () => {
      if (getStoredToken() !== token) return false
      try {
        const lists = await learningRequest<Lists>('me/lists', body)
        if (getStoredToken() !== token) return false
        setSavedCourses(lists.wishlist)
        setCart(lists.cart.map(c => c.id))
        setCartCourses(Object.fromEntries(lists.cart.map(c => [c.id, c])))
        return true
      } catch (error) {
        toast('Could not sync saved courses', getErrorMessage(error), 'error')
        return false
      }
    })
    listQueue.current = job.then(() => {})
    return job
  }, [toast])

  useEffect(() => {
    setCart([])
    setCartCourses({})
    setSavedCourses([])
    setUnreadMsg(0)
    if (!currentUser?.id) return
    let cancelled = false
    void syncLists()
    learningRequest<Mail>('me/messages').then(({ contacts }) => {
      if (!cancelled) setUnreadMsg(contacts.reduce((sum,c) => sum + c.unread, 0))
    }).catch(() => {})
    return () => { cancelled = true }
  }, [currentUser?.id, syncLists])

  const toggleWishlist = (courseId: string) => syncLists({ list: 'wishlist', courseId, add: !wishlist.includes(courseId) })
  const addToCart = (courseId: string) => syncLists({ list: 'cart', courseId, add: true })
  const removeFromCart = (courseId: string) => syncLists({ list: 'cart', courseId, add: false })

  const applyOrder = useCallback((token: string, order: StudentOrder, rows: StudentEnrollment[]) => {
    if (getStoredToken() !== token || order.status !== 'completed' || !rows.length ||
        !order.items?.length || !order.items.every(item => rows.some(row => row.courseId === item.courseId))) {
      throw new Error('Order completion could not be confirmed.')
    }
    const purchased = new Set(rows.map(row => row.courseId))
    setEnrollments(prev => [...prev.filter(row => !purchased.has(row.courseId)), ...rows.map(toEnrollment)])
    setOrders(prev => [toOrder(order), ...prev.filter(row => row.id !== order.id)])
    setCart(prev => prev.filter(id => !purchased.has(id)))
    setCartCourses(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !purchased.has(id))))
  }, [])

  const checkout = useCallback(async (): Promise<'completed' | 'redirected'> => {
    const token = getStoredToken()
    if (!currentUser || !token || !cart.length) throw new Error('Sign in and select courses to check out.')
    const result = await studentApi.checkout(token, { courseIds: cart })
    if ('authorizationUrl' in result) {
      window.location.assign(result.authorizationUrl)
      return 'redirected'
    }
    applyOrder(token, result.order, result.enrollments)
    return 'completed'
  }, [cart, currentUser, applyOrder])

  const verifyCheckout = useCallback(async (reference: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'Not authenticated.' }
    try {
      const result = await studentApi.verifyCheckout(token, reference)
      applyOrder(token, result.order, result.enrollments)
      return { ok: true, ...result }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser, applyOrder])

  const markNotificationsRead = useCallback(() => {
    setNotifications((n) => n.map((x) => ({ ...x, read: true })))
    const token = getStoredToken()
    if (token) studentApi.markNotificationsRead(token).catch(() => {})
  }, [])

  const updateProfile = useCallback(async (patch: Partial<AuthUser>) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      const { user } = await authApi.updateProfile(token, patch)
      setCurrentUser(normalizeUser(user))
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      await authApi.changePassword(token, { currentPassword, newPassword })
      await logout()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser, logout])

  const deleteAccount = useCallback(async () => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      await authApi.deleteAccount(token)
      clearStoredToken()
      setCurrentUser(null)
      setAuthStatus('unauthenticated')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser])

  const updatePreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      await authApi.updatePreferences(token, patch)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser])

  const changeEmail = useCallback(async (newEmail: string, password: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      const res = await authApi.changeEmail(token, { newEmail, password })
      setCurrentUser((u) => (u ? { ...u, email: res.email } : u))
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser])

  const uploadAvatar = useCallback(async (dataUrl: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      const res = await authApi.uploadAvatar(token, dataUrl)
      setCurrentUser((u) => (u ? { ...u, avatar: res.avatar } : u))
      return { ok: true, avatar: res.avatar }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser])

  const revokeSessions = useCallback(async () => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: 'You must be logged in.' }
    try {
      await authApi.revokeSessions(token)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: getErrorMessage(err) }
    }
  }, [currentUser])

  const resetAll = useCallback(() => {
    localStorage.clear()
    window.location.reload()
  }, [])

  const value: AppState = {
    authStatus, currentUser, savedCourses, enrollments, wishlist, cart, cartCourses, notifications,
    unreadMsg, setUnreadMsg, orders, certificates, toasts,
    login, register, logout, forgotPassword, resetPassword, verifyEmail, enroll, completeLesson,
    setCurrentLesson, toggleWishlist, addToCart, removeFromCart, checkout, verifyCheckout, markNotificationsRead,
    toast, dismissToast, updateProfile, changePassword, deleteAccount,
    updatePreferences, changeEmail, uploadAvatar, revokeSessions,
    refreshCertificates, resetAll
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
