import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { learningRequest, type Lists, type Mail, type SavedCourse } from './api/learning'
import type { AuthUser, Enrollment, Notification, Order, Certificate } from './types'
import { uid } from './utils'
import i18n from './i18n'
import { ApiError, onUnauthorized } from './api/client'
import { errorMessage } from './errorMessage'
import { clearAnswers } from './attempt'
import { checkoutOutcome, type CheckoutOutcome } from './checkoutOutcome'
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

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'
type LoadStatus = 'loading' | 'ready' | 'error'
type StudentDataStatus = Record<'enrollments' | 'orders' | 'certificates' | 'notifications', LoadStatus>

const STUDENT_DATA_LOADING: StudentDataStatus = { enrollments: 'loading', orders: 'loading', certificates: 'loading', notifications: 'loading' }

interface AppState {
  /** 'error' means there is a saved session that could not be checked, for example while offline. */
  authStatus: AuthStatus
  retrySession: () => void
  studentData: StudentDataStatus
  reloadStudentData: () => Promise<void>
  /** Cart and wishlist, which load together. */
  listsStatus: LoadStatus
  reloadLists: () => Promise<boolean>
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
  register: (name: string, email: string, password: string, ageGroup: 'adult' | 'child', guardianCode?: string) => Promise<{ ok: boolean; error?: string; user?: AuthUser; pendingConfirmation?: boolean }>
  logout: () => Promise<void>
  /** The visitor chose to leave: the auth guard sends them home instead of to a login that returns here. */
  signOut: () => void
  signedOut: boolean
  clearSignedOut: () => void
  forgotPassword: (email: string) => Promise<{ ok: boolean; error?: string }>
  resetPassword: (token: string, password: string) => Promise<{ ok: boolean; error?: string }>
  verifyEmail: (token: string) => Promise<{ ok: boolean; error?: string }>
  enroll: (courseId: string) => Promise<boolean>
  completeLesson: (courseId: string, lessonId: string) => Promise<boolean>
  setCurrentLesson: (courseId: string, lessonId: string) => void
  toggleWishlist: (courseId: string) => Promise<boolean>
  addToCart: (courseId: string) => Promise<boolean>
  removeFromCart: (courseId: string) => Promise<boolean>
  checkout: () => Promise<CheckoutOutcome>
  verifyCheckout: (reference: string) => Promise<CheckoutOutcome>
  markNotificationsRead: () => void
  toast: (title: string, message?: string, kind?: Toast['kind']) => void
  dismissToast: (id: string) => void
  updateProfile: (patch: Partial<AuthUser>) => Promise<{ ok: boolean; error?: string }>
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; error?: string }>
  deleteAccount: (password: string) => Promise<{ ok: boolean; error?: string }>
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<{ ok: boolean; error?: string }>
  changeEmail: (newEmail: string, password: string) => Promise<{ ok: boolean; error?: string; pendingEmail?: string }>
  uploadAvatar: (dataUrl: string) => Promise<{ ok: boolean; error?: string; avatar?: string }>
  revokeSessions: () => Promise<{ ok: boolean; error?: string }>
  refreshCertificates: () => Promise<void>
  resetAll: () => void
}

const Ctx = createContext<AppState | null>(null)

function normalizeUser(user: AuthUser): AuthUser {
  return {
    ...user,
    avatar: user.avatar ?? '',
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
  const [listsStatus, setListsStatus] = useState<LoadStatus>('loading')
  const listQueue = useRef(Promise.resolve())
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading')
  const [sessionAttempt, setSessionAttempt] = useState(0)
  const [studentData, setStudentData] = useState<StudentDataStatus>(STUDENT_DATA_LOADING)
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

  // Each list succeeds or fails on its own, so one failing endpoint cannot make the others look empty.
  const hydrateStudentData = useCallback(async (token: string) => {
    const load = async <T,>(name: keyof StudentDataStatus, request: Promise<T>, apply: (result: T) => void) => {
      let status: LoadStatus = 'ready'
      try {
        const result = await request
        if (getStoredToken() !== token) return
        apply(result)
      } catch {
        if (getStoredToken() !== token) return
        status = 'error'
      }
      setStudentData((s) => ({ ...s, [name]: status }))
    }
    setStudentData(STUDENT_DATA_LOADING)
    await Promise.all([
      load('enrollments', studentApi.listEnrollments(token), (r) => setEnrollments(r.enrollments.map(toEnrollment))),
      load('orders', studentApi.listOrders(token), (r) => setOrders(r.orders.map(toOrder))),
      load('certificates', studentApi.listCertificates(token), (r) => setCertificates(r.certificates.map((c) => ({
        id: c.id,
        userId: c.userId,
        courseId: c.courseId,
        instructorId: c.instructorId,
        issuedAt: c.issuedAt,
        completionDate: c.completionDate,
        verificationCode: c.verificationCode,
        course: c.course
      })))),
      load('notifications', studentApi.listNotifications(token), (r) => setNotifications(r.notifications.map((n) => ({
        id: n.id,
        userId: n.userId,
        type: n.type,
        title: n.title,
        message: n.message,
        read: n.read,
        createdAt: n.createdAt,
        link: n.link
      }))))
    ])
  }, [])

  const reloadStudentData = useCallback(async () => {
    const token = getStoredToken()
    if (token) await hydrateStudentData(token)
  }, [hydrateStudentData])

  const retrySession = useCallback(() => setSessionAttempt((n) => n + 1), [])

  useEffect(() => {
    const token = getStoredToken()
    if (!token) {
      setAuthStatus('unauthenticated')
      return
    }
    let cancelled = false
    setAuthStatus('loading')
    authApi.me(token)
      .then(({ user }) => {
        if (cancelled || getStoredToken() !== token) return
        setCurrentUser(normalizeUser(user))
        setAuthStatus('authenticated')
        hydrateStudentData(token)
      })
      .catch(() => {
        // A rejected token was already cleared by onUnauthorized, and someone
        // may have logged in while this check was still running.
        if (cancelled || getStoredToken() !== token) return
        setCurrentUser(null)
        setAuthStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [hydrateStudentData, sessionAttempt])

  const login = useCallback(async (email: string, password: string) => {
    try {
      const { user, token } = await authApi.login({ email, password })
      storeToken(token)
      setCurrentUser(normalizeUser(user))
      setAuthStatus('authenticated')
      hydrateStudentData(token)
      return { ok: true, user: normalizeUser(user) }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [hydrateStudentData])

  const register = useCallback(async (name: string, email: string, password: string, ageGroup: 'adult' | 'child', guardianCode?: string) => {
    try {
      const { user, pendingConfirmation } = await authApi.register({ name, email, password, ageGroup, guardianCode })
      return { ok: true, user: normalizeUser(user), pendingConfirmation: !!pendingConfirmation }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [])

  const clearSession = useCallback(() => {
    clearStoredToken()
    setCertificates([])
    setEnrollments([])
    setOrders([])
    setNotifications([])
    setCurrentUser(null)
    setAuthStatus('unauthenticated')
  }, [])

  // Pages that need an account then redirect to login and come back afterwards.
  useEffect(() => {
    onUnauthorized((token) => {
      if (getStoredToken() !== token) return
      clearSession()
      toast(i18n.t('common.sessionEnded'), undefined, 'info')
    })
  }, [clearSession, toast])

  const logout = useCallback(async () => {
    const token = getStoredToken()
    clearAnswers()
    clearSession()
    if (token) {
      try {
        await authApi.logout(token)
      } catch {
        /* ignore */
      }
    }
  }, [clearSession])

  const [signedOut, setSignedOut] = useState(false)
  const clearSignedOut = useCallback(() => setSignedOut(false), [])
  const signOut = useCallback(() => {
    setSignedOut(true)
    void logout()
  }, [logout])

  const forgotPassword = useCallback(async (email: string) => {
    try {
      await authApi.forgotPassword(email)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [])

  const resetPassword = useCallback(async (token: string, password: string) => {
    try {
      await authApi.resetPassword({ token, password })
      // The server ends every session on a reset, including the one on this device.
      await logout()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [logout])

  const verifyEmail = useCallback(async (token: string) => {
    try {
      await authApi.verifyEmail(token)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [])

  const refreshCertificates = useCallback(async () => {
    const token = getStoredToken()
    if (!token) return
    try {
      const { certificates } = await studentApi.listCertificates(token)
      if (getStoredToken() === token) setCertificates(certificates)
    } catch (error) {
      toast(i18n.t('mycert.refreshFailed'), errorMessage(error), 'error')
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
      toast(i18n.t('course.enrollFailed'), errorMessage(error), 'error')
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
      toast(i18n.t('player.progressFailed'), errorMessage(error), 'error')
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
      toast(i18n.t('nav.signInToSave'), undefined, 'info')
      return Promise.resolve(false)
    }
    if (!body) setListsStatus('loading')
    const job = listQueue.current.then(async () => {
      if (getStoredToken() !== token) return false
      try {
        const lists = await learningRequest<Lists>('me/lists', body)
        if (getStoredToken() !== token) return false
        setSavedCourses(lists.wishlist)
        setCart(lists.cart.map(c => c.id))
        setCartCourses(Object.fromEntries(lists.cart.map(c => [c.id, c])))
        setListsStatus('ready')
        return true
      } catch (error) {
        if (!body && getStoredToken() === token) setListsStatus('error')
        toast(i18n.t('nav.listsFailed'), errorMessage(error), 'error')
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

  const reloadLists = useCallback(() => syncLists(), [syncLists])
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

  const settle = useCallback(async (token: string, request: Promise<unknown>, reference?: string): Promise<CheckoutOutcome> => {
    try {
      const outcome = checkoutOutcome(200, await request, reference)
      if (outcome.kind === 'completed') applyOrder(token, outcome.order, outcome.enrollments)
      return outcome
    } catch (err) {
      if (!(err instanceof ApiError)) return { kind: 'pending', reference }
      const outcome = checkoutOutcome(err.status, err.body, reference)
      return outcome.kind === 'rejected' ? { ...outcome, message: errorMessage(err) } : outcome
    }
  }, [applyOrder])

  const checkout = useCallback(async (): Promise<CheckoutOutcome> => {
    const token = getStoredToken()
    if (!currentUser || !token || !cart.length) return { kind: 'rejected' }
    const outcome = await settle(token, studentApi.checkout(token, { courseIds: cart }))
    if (outcome.kind === 'redirect') window.location.assign(outcome.url)
    return outcome
  }, [cart, currentUser, settle])

  const verifyCheckout = useCallback(async (reference: string): Promise<CheckoutOutcome> => {
    const token = getStoredToken()
    if (!currentUser || !token) return { kind: 'pending', reference }
    return settle(token, studentApi.verifyCheckout(token, reference), reference)
  }, [currentUser, settle])

  const markNotificationsRead = useCallback(() => {
    setNotifications((n) => n.map((x) => ({ ...x, read: true })))
    const token = getStoredToken()
    if (token) studentApi.markNotificationsRead(token).catch(() => {})
  }, [])

  const updateProfile = useCallback(async (patch: Partial<AuthUser>) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      const { user } = await authApi.updateProfile(token, patch)
      setCurrentUser(normalizeUser(user))
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [currentUser])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      await authApi.changePassword(token, { currentPassword, newPassword })
      await logout()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [currentUser, logout])

  const deleteAccount = useCallback(async (password: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      await authApi.deleteAccount(token, password)
      const userId = currentUser.id
      clearAnswers()
      try {
        const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
        names.forEach((name) => {
          if (name?.startsWith(`dha:notes:${userId}:`) || name?.startsWith(`dha:studio:${userId}:`)) localStorage.removeItem(name)
        })
      } catch { /* Storage may be unavailable. */ }
      setSignedOut(true)
      clearSession()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [clearSession, currentUser])

  const updatePreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      await authApi.updatePreferences(token, patch)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [currentUser])

  const changeEmail = useCallback(async (newEmail: string, password: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      const res = await authApi.changeEmail(token, { newEmail, password })
      // With pendingEmail set, the old address stays in use until the new one is confirmed.
      setCurrentUser((u) => (u ? { ...u, email: res.email ?? u.email } : u))
      return { ok: true, pendingEmail: res.pendingEmail ?? undefined }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [currentUser])

  const uploadAvatar = useCallback(async (dataUrl: string) => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      const res = await authApi.uploadAvatar(token, dataUrl)
      setCurrentUser((u) => (u ? { ...u, avatar: res.avatar } : u))
      return { ok: true, avatar: res.avatar }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [currentUser])

  const revokeSessions = useCallback(async () => {
    const token = getStoredToken()
    if (!currentUser || !token) return { ok: false, error: i18n.t('common.loginRequired') }
    try {
      await authApi.revokeSessions(token)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }, [currentUser])

  const resetAll = useCallback(() => {
    localStorage.clear()
    window.location.reload()
  }, [])

  const value: AppState = {
    authStatus, retrySession, studentData, reloadStudentData, listsStatus, reloadLists, currentUser, savedCourses, enrollments, wishlist, cart, cartCourses, notifications,
    unreadMsg, setUnreadMsg, orders, certificates, toasts,
    login, register, logout, signOut, signedOut, clearSignedOut, forgotPassword, resetPassword, verifyEmail, enroll, completeLesson,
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
