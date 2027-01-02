import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ChevronDown, ChevronUp, Copy, Download, Eye, FilePlus2,
  GripVertical, HelpCircle, ImagePlus, Layers, ListChecks, Loader2, Plus, Save, Settings2, Sparkles, Trash2, Video
} from 'lucide-react'
import type { AssessmentQuestion, Course, CourseStatus, LessonType } from '../lib/types'
import { courseApi, publicApi, getStoredToken, type AdminCategory, type AdminCourseFull } from '../lib/api/auth'
import { ApiError } from '../lib/api/client'
import i18n from '../lib/i18n'
import { courseLanguageCode } from '../lib/i18n/languages'
import { useApp } from '../lib/store'
import { Badge, Button, Input } from '../components/ui'
import { CoursePreviewPlayer } from '../components/cards'
import { formatDuration, formatPrice } from '../lib/localFormat'
import { cn, uid } from '../lib/utils'

// Default titles are saved with the course, so they use its language, not the author's interface language.
const courseText = (language: string) => i18n.getFixedT([courseLanguageCode(language), 'en'])
const untitled = (language: string, kind: 'Section' | 'Lesson' | 'Assessment' | 'Question', n: number) => courseText(language)(`instrCourses.untitled${kind}`, { n })
const copyOf = (language: string, title: string) => courseText(language)('instrCourses.copyOf', { title })

interface StudioLesson {
  id: string
  title: string
  type: LessonType
  duration: number
  content: string
  videoUrl?: string
  resourceUrl?: string
}

interface StudioSection {
  id: string
  title: string
  lessons: StudioLesson[]
}

interface StudioQuestion {
  id: string
  type: AssessmentQuestion['type']
  question: string
  options: string[]
  answer: string
  explanation: string
}

interface StudioAssessment {
  id: string
  title: string
  description: string
  timeLimit: number
  passingScore: number
  retakeLimit: number
  questions: StudioQuestion[]
}

interface StudioFaq {
  id: string
  q: string
  a: string
}

interface StudioDraft {
  title: string
  subtitle: string
  description: string
  longDescription: string
  categoryId: string
  level: 'Beginner' | 'Intermediate' | 'Advanced'
  language: string
  thumbnail: string
  previewVideo: string
  price: string
  discountPrice: string
  hasCertificate: boolean
  status: CourseStatus
  objectives: string[]
  requirements: string[]
  sections: StudioSection[]
  assessments: StudioAssessment[]
  faqs: StudioFaq[]
}

const LESSON_TYPES: LessonType[] = ['video', 'article', 'pdf', 'audio', 'quiz', 'assignment', 'exam', 'project']
const QUESTION_TYPES: AssessmentQuestion['type'][] = ['mc', 'multi', 'truefalse', 'short', 'essay', 'fill']

const lessonTypeKey = (t: LessonType) => `instrCourses.lessonType${t[0].toUpperCase()}${t.slice(1)}`
const questionTypeKey = (t: AssessmentQuestion['type']) => `instrCourses.qtype${t[0].toUpperCase()}${t.slice(1)}`

const placeholderThumb = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="320" y="190" font-family="system-ui" font-size="28" fill="#ffffff" text-anchor="middle" opacity="0.85">HamaAcademy</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

async function coverImageBlob(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error(i18n.t('instrCourses.uploadFailedBody'))
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error(i18n.t('instrCourses.uploadFailedBody')))
      image.src = url
    })
    const sourceWidth = image.naturalWidth
    const sourceHeight = image.naturalHeight
    if (!sourceWidth || !sourceHeight) throw new Error(i18n.t('instrCourses.uploadFailedBody'))
    const ratio = 16 / 9
    let sx = 0, sy = 0, sw = sourceWidth, sh = sourceHeight
    if (sw / sh > ratio) { sw = sh * ratio; sx = (sourceWidth - sw) / 2 }
    else { sh = sw / ratio; sy = (sourceHeight - sh) / 2 }
    const width = Math.min(1280, Math.round(sw))
    const height = Math.round(width / ratio)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error(i18n.t('instrCourses.uploadFailedBody'))
    context.drawImage(image, sx, sy, sw, sh, 0, 0, width, height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(i18n.t('instrCourses.uploadFailedBody'))), 'image/webp', 0.82)
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function blank(): StudioDraft {
  return {
    title: '',
    subtitle: '',
    description: '',
    longDescription: '',
    categoryId: '',
    level: 'Beginner',
    language: 'English',
    thumbnail: '',
    previewVideo: '',
    price: '15000',
    discountPrice: '',
    hasCertificate: true,
    status: 'draft',
    objectives: [''],
    requirements: [''],
    sections: [
      {
        id: crypto.randomUUID(),
        title: '',
        lessons: [{ id: crypto.randomUUID(), title: '', type: 'video', duration: 10, content: '' }]
      }
    ],
    assessments: [],
    faqs: []
  }
}

function toContentInput(d: StudioDraft, courseId?: string) {
  return {
    title: d.title,
    subtitle: d.subtitle,
    description: d.description,
    longDescription: d.longDescription,
    categoryId: d.categoryId,
    level: d.level,
    language: d.language,
    thumbnail: d.thumbnail,
    previewVideo: d.previewVideo ?? '',
    price: Number(d.price) || 0,
    discountPrice: d.discountPrice ? Number(d.discountPrice) : null,
    hasCertificate: d.hasCertificate,
    status: d.status,
    objectives: d.objectives.filter(Boolean),
    requirements: d.requirements.filter(Boolean),
    sections: d.sections.map((s, si) => ({
      id: s.id,
      title: s.title || untitled(d.language, 'Section', si + 1),
      lessons: s.lessons.map((l, li) => ({
        id: l.id,
        title: l.title || untitled(d.language, 'Lesson', li + 1),
        type: l.type,
        duration: l.duration || 0,
        content: l.content,
        videoUrl: l.videoUrl,
        resourceUrl: l.resourceUrl
      }))
    })),
    assessments: d.assessments.map((a, ai) => ({
      id: a.id,
      title: a.title || untitled(d.language, 'Assessment', ai + 1),
      description: a.description,
      timeLimit: a.timeLimit,
      passingScore: a.passingScore,
      retakeLimit: a.retakeLimit,
      questions: a.questions.map((q, qi) => ({
        id: q.id,
        type: q.type,
        question: q.question || untitled(d.language, 'Question', qi + 1),
        options: q.options,
        answer: q.answer,
        explanation: q.explanation
      }))
    })),
    faqs: d.faqs.filter((f) => f.q || f.a)
  }
}

/** Editor revision of a loaded or saved course; undefined when the server does not send one. */
const revisionOf = (course: AdminCourseFull) => (course as AdminCourseFull & { revision?: number }).revision

function toCourse(d: StudioDraft, instructorId: string): Course {
  const sections = d.sections.map((s, si) => ({
    id: s.id,
    title: s.title || untitled(d.language, 'Section', si + 1),
    lessons: s.lessons.map((l, li) => ({
      id: l.id,
      title: l.title || untitled(d.language, 'Lesson', li + 1),
      type: l.type,
      duration: l.duration || 0,
      content: l.content,
      videoUrl: l.videoUrl,
      resourceUrl: l.resourceUrl
    }))
  }))
  const duration = sections.reduce((a, s) => a + s.lessons.reduce((x, l) => x + (l.duration || 0), 0), 0)
  const slug = d.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'course'
  return {
    id: 'draft',
    slug,
    title: d.title.trim() || i18n.t('instrCourses.untitledCourse'),
    subtitle: d.subtitle,
    description: d.description,
    longDescription: d.longDescription,
    categoryId: d.categoryId,
    instructorId,
    thumbnail: d.thumbnail || placeholderThumb(),
    previewVideo: d.previewVideo || undefined,
    price: Number(d.price) || 0,
    discountPrice: d.discountPrice ? Number(d.discountPrice) : undefined,
    rating: 0,
    reviewCount: 0,
    studentCount: 0,
    duration,
    level: d.level,
    language: d.language,
    lastUpdated: new Date().toISOString().slice(0, 10),
    hasCertificate: d.hasCertificate,
    isFeatured: false,
    isTrending: false,
    isNew: true,
    status: d.status,
    objectives: d.objectives.filter(Boolean).map((text) => ({ id: uid('ob'), text })),
    requirements: d.requirements.filter(Boolean).map((text) => ({ id: uid('req'), text })),
    sections,
    reviews: [],
    faqs: d.faqs.filter((f) => f.q || f.a).map((f) => ({ q: f.q, a: f.a }))
  }
}

type Selection = { section: number; lesson?: number } | null

export default function CourseStudio() {
  const { id } = useParams()
  const nav = useNavigate()
  const { t } = useTranslation()
  const { currentUser, toast } = useApp()
  const isEdit = Boolean(id)
  const key = `dha:studio:${currentUser?.id}:${id ?? 'new'}`

  const [categories, setCategories] = useState<AdminCategory[]>([])
  const [loading, setLoading] = useState(Boolean(id))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<'details' | 'curriculum' | 'assessments' | 'faqs' | 'preview'>('details')
  const [draft, setDraft] = useState<StudioDraft>(() => {
    const raw = localStorage.getItem(key)
    if (raw) {
      try {
        const p = JSON.parse(raw)
        if (p && p.title !== undefined && Array.isArray(p.sections)) return p as StudioDraft
      } catch { /* ignore */ }
    }
    return blank()
  })
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved')
  // Two overlapping saves would send the same revision and the second would look stale.
  const savingRef = useRef(false)
  // The revision this draft is based on. The server refuses a save based on an older one.
  const revisionRef = useRef<number | undefined>(undefined)
  const [conflict, setConflict] = useState(false)
  const [sel, setSel] = useState<Selection>(null)
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const [uploadingPreview, setUploadingPreview] = useState(false)
  const [uploadingThumbnail, setUploadingThumbnail] = useState(false)

  const isAdmin = currentUser?.role === 'admin'

  const [, setTitlesReady] = useState('')
  // English is needed too: an untitled course is created with an English title,
  // because the server drops other letters when it makes the web address.
  const loadTitles = useCallback(async () => {
    const code = courseLanguageCode(draft.language)
    await i18n.loadLanguages([code, 'en'])
    setTitlesReady(code)
  }, [draft.language])
  useEffect(() => { void loadTitles() }, [loadTitles])

  const loadCategories = useCallback(async () => {
    const token = getStoredToken()
    if (!token) return
    try {
      const res = await publicApi.listCategories()
      if (res.categories.length > 0) {
        setCategories(res.categories)
        setDraft((d) => (d.categoryId ? d : { ...d, categoryId: res.categories[0].id }))
      }
    } catch (error) {
      toast(i18n.t('instrCourses.categoriesFailed'), error instanceof Error ? error.message : undefined, 'error')
    }
  }, [toast])

  const loadFull = useCallback(async () => {
    const token = getStoredToken()
    if (!id || !token) return
    setLoading(true)
    setLoadError(null)
    try {
      const res = isAdmin
        ? await courseApi.getCourseFull(token, id)
        : await courseApi.instructorGetCourseFull(token, id)
      const full = res.course
      const d: StudioDraft = {
        title: full.title,
        subtitle: full.subtitle,
        description: full.description,
        longDescription: full.longDescription,
        categoryId: full.categoryId,
        level: full.level,
        language: full.language,
        thumbnail: full.thumbnail ?? '',
        previewVideo: full.previewVideo ?? '',
        price: String(full.price ?? 0),
        discountPrice: full.discountPrice != null ? String(full.discountPrice) : '',
        hasCertificate: full.hasCertificate,
        status: full.status,
        objectives: full.objectives.length > 0 ? full.objectives : [''],
        requirements: full.requirements.length > 0 ? full.requirements : [''],
        sections: full.sections.length > 0 ? full.sections.map((s) => ({
          id: s.id,
          title: s.title,
          lessons: s.lessons.map((l) => ({
            id: l.id,
            title: l.title,
            type: l.type as StudioLesson['type'],
            duration: l.duration,
            content: l.content,
            videoUrl: l.videoUrl,
            resourceUrl: l.resourceUrl
          }))
        })) : [{ id: crypto.randomUUID(), title: '', lessons: [{ id: crypto.randomUUID(), title: '', type: 'video', duration: 10, content: '' }] }],
        assessments: full.assessments.map((a) => ({
          id: a.id,
          title: a.title,
          description: a.description ?? '',
          timeLimit: a.timeLimit ?? 30,
          passingScore: a.passingScore ?? 60,
          retakeLimit: a.retakeLimit ?? 3,
          questions: a.questions.map((q) => ({
            id: q.id,
            type: q.type as StudioQuestion['type'],
            question: q.question,
            options: q.options ?? [],
            answer: q.answer ?? '',
            explanation: q.explanation ?? ''
          }))
        })),
        faqs: full.faqs.map((f) => ({ id: uid('faq'), q: f.q, a: f.a }))
      }
      setDraft(d)
      revisionRef.current = revisionOf(full)
      setConflict(false)
      setSaveState('saved')
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('instrCourses.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [id, t, isAdmin])

  useEffect(() => {
    loadCategories()
    if (isEdit) loadFull()
  }, [loadCategories, loadFull, isEdit])

  useEffect(() => {
    setSaveState('dirty')
    const t2 = setTimeout(() => {
      localStorage.setItem(key, JSON.stringify(draft))
      setSaveState('saved')
    }, 700)
    return () => clearTimeout(t2)
  }, [draft, key])

  const patch = (p: Partial<StudioDraft>) => setDraft((d) => ({ ...d, ...p }))

  const setSectionTitle = (si: number, title: string) =>
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === si ? { ...s, title } : s)) }))

  const addSection = () => {
    const sec: StudioSection = { id: crypto.randomUUID(), title: '', lessons: [{ id: crypto.randomUUID(), title: '', type: 'video', duration: 10, content: '' }] }
    setDraft((d) => ({ ...d, sections: [...d.sections, sec] }))
    setSel({ section: draft.sections.length })
  }

  const removeSection = (si: number) => {
    setDraft((d) => ({ ...d, sections: d.sections.filter((_, i) => i !== si) }))
    setSel(null)
  }

  const moveSection = (si: number, dir: -1 | 1) => {
    setDraft((d) => {
      const sections = [...d.sections]
      const target = si + dir
      if (target < 0 || target >= sections.length) return d
      ;[sections[si], sections[target]] = [sections[target], sections[si]]
      return { ...d, sections }
    })
    setSel({ section: si + dir })
  }

  const duplicateSection = (si: number) => {
    const source = draft.sections[si]
    if (!source) return
    const copy: StudioSection = {
      ...source,
      id: crypto.randomUUID(),
      title: source.title ? copyOf(draft.language, source.title) : '',
      lessons: source.lessons.map((lesson) => ({ ...lesson, id: crypto.randomUUID(), title: lesson.title ? copyOf(draft.language, lesson.title) : '' }))
    }
    setDraft((d) => ({ ...d, sections: [...d.sections.slice(0, si + 1), copy, ...d.sections.slice(si + 1)] }))
    setSel({ section: si + 1 })
  }

  const addLesson = (si: number) => {
    const les: StudioLesson = { id: crypto.randomUUID(), title: '', type: 'video', duration: 10, content: '' }
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === si ? { ...s, lessons: [...s.lessons, les] } : s)) }))
    setSel({ section: si, lesson: draft.sections[si].lessons.length })
  }

  const removeLesson = (si: number, li: number) => {
    setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === si ? { ...s, lessons: s.lessons.filter((_, j) => j !== li) } : s)) }))
    setSel(null)
  }

  const patchLesson = (si: number, li: number, p: Partial<StudioLesson>) =>
    setDraft((d) => ({
      ...d,
      sections: d.sections.map((s, i) => (i === si ? { ...s, lessons: s.lessons.map((l, j) => (j === li ? { ...l, ...p } : l)) } : s))
    }))

  const insertLessonMarkup = (si: number, li: number, markup: string, wrap?: [string, string]) => {
    const field = document.getElementById(`lesson-content-${si}-${li}`) as HTMLTextAreaElement | null
    const lesson = draft.sections[si]?.lessons[li]
    if (!lesson) return
    const start = field?.selectionStart ?? lesson.content.length
    const end = field?.selectionEnd ?? lesson.content.length
    const selected = lesson.content.slice(start, end)
    const value = wrap ? `${lesson.content.slice(0, start)}${wrap[0]}${selected || 'Text'}${wrap[1]}${lesson.content.slice(end)}` : `${lesson.content.slice(0, start)}${markup}${lesson.content.slice(end)}`
    patchLesson(si, li, { content: value })
    requestAnimationFrame(() => { const next = document.getElementById(`lesson-content-${si}-${li}`) as HTMLTextAreaElement | null; next?.focus(); next?.setSelectionRange(start + value.length - (lesson.content.length - (end - start)), start + value.length - (lesson.content.length - (end - start))) })
  }

  const insertMedia = (si: number, li: number, type: 'image' | 'video' | 'pdf') => {
    const url = window.prompt(type === 'image' ? i18n.t('instrCourses.promptImage') : type === 'video' ? i18n.t('instrCourses.promptVideo') : i18n.t('instrCourses.promptPdf'))
    if (!url?.trim()) return
    const safe = url.trim().replace(/"/g, '&quot;')
    const markup = type === 'image'
      ? `<figure><img src="${safe}" alt="Lesson image" style="max-width:100%;height:auto;border-radius:12px" /><figcaption>Image caption</figcaption></figure>`
      : type === 'video'
        ? /youtube\.com|youtu\.be|vimeo\.com/.test(safe) ? `<div class="lesson-video"><iframe src="${safe}" title="Lesson video" width="100%" height="420" allowfullscreen></iframe></div>` : `<video controls src="${safe}" style="width:100%;max-height:480px"></video>`
        : `<p><a href="${safe}" target="_blank" rel="noopener noreferrer">📄 Open or download lesson PDF</a></p>`
    insertLessonMarkup(si, li, `\n${markup}\n`)
  }

  const uploadLessonFile = async (si: number, li: number, file?: File) => {
    if (!file) return
    if (!id) {
      toast(i18n.t('instrCourses.saveFirst'), i18n.t('instrCourses.saveFirstBody'), 'info')
      return
    }
    setUploadingMedia(true)
    try {
      const result = await courseApi.uploadLessonMedia(getStoredToken() ?? '', id, file)
      const safe = result.url.replace(/"/g, '&quot;')
      const markup = result.type.startsWith('image/')
        ? `<figure><img src="${safe}" alt="${file.name.replace(/[<>]/g, '')}" style="max-width:100%;height:auto;border-radius:12px" /><figcaption>${file.name.replace(/[<>]/g, '')}</figcaption></figure>`
        : result.type === 'application/pdf'
          ? `<p><a href="${safe}" target="_blank" rel="noopener noreferrer">📄 ${file.name.replace(/[<>]/g, '')}</a></p>`
          : `<video controls src="${safe}" style="width:100%;max-height:480px"></video>`
      insertLessonMarkup(si, li, `\n${markup}\n`)
      toast(i18n.t('instrCourses.fileUploaded'), i18n.t('instrCourses.fileUploadedBody', { name: file.name }))
    } catch (err) {
      toast(i18n.t('instrCourses.uploadFailed'), err instanceof Error ? err.message : i18n.t('instrCourses.uploadFailedBody'), 'error')
    } finally {
      setUploadingMedia(false)
    }
  }

  const uploadThumbnailFile = async (file?: File) => {
    if (!file) return
    if (!id) {
      toast(i18n.t('instrCourses.saveFirst'), i18n.t('instrCourses.saveFirstBody'), 'info')
      return
    }
    setUploadingThumbnail(true)
    try {
      const blob = await coverImageBlob(file)
      const result = await courseApi.uploadCourseThumbnail(getStoredToken() ?? '', id, blob)
      patch({ thumbnail: result.url })
      toast(i18n.t('instrCourses.thumbnailUploaded'), file.name)
    } catch (err) {
      toast(i18n.t('instrCourses.uploadFailed'), err instanceof Error ? err.message : i18n.t('instrCourses.uploadFailedBody'), 'error')
    } finally {
      setUploadingThumbnail(false)
    }
  }

  const uploadPreviewVideo = async (file?: File) => {
    if (!file) return
    if (!id) {
      toast(i18n.t('instrCourses.saveFirst'), i18n.t('instrCourses.saveFirstBody'), 'info')
      return
    }
    setUploadingPreview(true)
    try {
      const result = await courseApi.uploadLessonMedia(getStoredToken() ?? '', id, file)
      patch({ previewVideo: result.url })
      toast(i18n.t('instrCourses.previewVideoUploaded'), file.name)
    } catch (err) {
      toast(i18n.t('instrCourses.uploadFailed'), err instanceof Error ? err.message : i18n.t('instrCourses.uploadFailedBody'), 'error')
    } finally {
      setUploadingPreview(false)
    }
  }

  const moveLesson = (si: number, li: number, dir: -1 | 1) => {
    setDraft((d) => {
      const sections = d.sections.map((s, i) => {
        if (i !== si) return s
        const lessons = [...s.lessons]
        const target = li + dir
        if (target < 0 || target >= lessons.length) return s
        ;[lessons[li], lessons[target]] = [lessons[target], lessons[li]]
        return { ...s, lessons }
      })
      return { ...d, sections }
    })
    setSel({ section: si, lesson: li + dir })
  }

  const duplicateLesson = (si: number, li: number) => {
    const source = draft.sections[si]?.lessons[li]
    if (!source) return
    const copy = { ...source, id: crypto.randomUUID(), title: source.title ? copyOf(draft.language, source.title) : '' }
    setDraft((d) => ({ ...d, sections: d.sections.map((section, i) => i === si ? { ...section, lessons: [...section.lessons.slice(0, li + 1), copy, ...section.lessons.slice(li + 1)] } : section) }))
    setSel({ section: si, lesson: li + 1 })
  }

  const exportDraft = () => {
    const blob = new Blob([JSON.stringify({ format: 'hama-course-draft', version: 1, exportedAt: new Date().toISOString(), draft }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${(draft.title || 'hama-course').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const importDraft = async (file?: File) => {
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text())
      const candidate = parsed?.format === 'hama-course-draft' ? parsed.draft : parsed
      if (!candidate || typeof candidate.title !== 'string' || !Array.isArray(candidate.sections) || !Array.isArray(candidate.objectives) || !Array.isArray(candidate.requirements)) {
        throw new Error(i18n.t('instrCourses.draftInvalid'))
      }
      setDraft({ ...blank(), ...candidate })
      setTab('details')
      toast(i18n.t('instrCourses.draftImported'), i18n.t('instrCourses.draftImportedBody'))
    } catch (err) {
      toast(i18n.t('instrCourses.importFailed'), err instanceof Error && !(err instanceof SyntaxError) ? err.message : i18n.t('instrCourses.importFailedBody'), 'error')
    }
  }

  const addAssessment = () => {
    const a: StudioAssessment = {
      id: crypto.randomUUID(),
      title: '',
      description: '',
      timeLimit: 30,
      passingScore: 70,
      retakeLimit: 3,
      questions: [{ id: crypto.randomUUID(), type: 'mc', question: '', options: ['', ''], answer: '0', explanation: '' }]
    }
    setDraft((d) => ({ ...d, assessments: [...d.assessments, a] }))
  }

  const removeAssessment = (ai: number) =>
    setDraft((d) => ({ ...d, assessments: d.assessments.filter((_, i) => i !== ai) }))

  const patchAssessment = (ai: number, p: Partial<StudioAssessment>) =>
    setDraft((d) => ({ ...d, assessments: d.assessments.map((a, i) => (i === ai ? { ...a, ...p } : a)) }))

  const addQuestion = (ai: number) => {
    const q: StudioQuestion = { id: crypto.randomUUID(), type: 'mc', question: '', options: ['', ''], answer: '0', explanation: '' }
    setDraft((d) => ({ ...d, assessments: d.assessments.map((a, i) => (i === ai ? { ...a, questions: [...a.questions, q] } : a)) }))
  }

  const removeQuestion = (ai: number, qi: number) =>
    setDraft((d) => ({ ...d, assessments: d.assessments.map((a, i) => (i === ai ? { ...a, questions: a.questions.filter((_, j) => j !== qi) } : a)) }))

  const patchQuestion = (ai: number, qi: number, p: Partial<StudioQuestion>) =>
    setDraft((d) => ({
      ...d,
      assessments: d.assessments.map((a, i) => (i === ai ? { ...a, questions: a.questions.map((q, j) => (j === qi ? { ...q, ...p } : q)) } : a))
    }))

  const addFaq = () => setDraft((d) => ({ ...d, faqs: [...d.faqs, { id: uid('faq'), q: '', a: '' }] }))
  const removeFaq = (fi: number) => setDraft((d) => ({ ...d, faqs: d.faqs.filter((_, i) => i !== fi) }))
  const patchFaq = (fi: number, p: Partial<StudioFaq>) =>
    setDraft((d) => ({ ...d, faqs: d.faqs.map((f, i) => (i === fi ? { ...f, ...p } : f)) }))

  const totalLessons = draft.sections.reduce((a, s) => a + s.lessons.length, 0)
  const totalMinutes = draft.sections.reduce((a, s) => a + s.lessons.reduce((x, l) => x + (l.duration || 0), 0), 0)
  const preview = toCourse(draft, currentUser?.id ?? 'u1')

  const checklist = [
    { ok: draft.title.trim().length > 0, label: t('instrCourses.checklist1') },
    { ok: draft.sections.length > 0 && totalLessons > 0, label: t('instrCourses.checklist2') },
    { ok: draft.assessments.length > 0, label: t('instrCourses.checklist3') }
  ]
  const complete = checklist.every((c) => c.ok)

  const saveExisting = async (token: string, courseId: string, d: StudioDraft) => {
    const content = { ...toContentInput(d), revision: revisionRef.current }
    const saved = isAdmin
      ? await courseApi.saveCourseContent(token, courseId, content)
      : await courseApi.instructorSaveCourseContent(token, courseId, content)
    revisionRef.current = revisionOf(saved.course)
    return saved
  }

  // The save endpoint answers 409 only when the revision is stale.
  const isStale = (err: unknown) => isEdit && err instanceof ApiError && err.status === 409

  const saveNow = async () => {
    if (savingRef.current) return
    savingRef.current = true
    localStorage.setItem(key, JSON.stringify(draft))
    setSaveState('saving')
    const token = getStoredToken()
    try {
      await loadTitles()
      if (isEdit && id && token) {
        await saveExisting(token, id, draft)
      } else if (token && currentUser) {
        const catId = draft.categoryId || categories[0]?.id
        if (!catId) throw new Error(t('instrCourses.categoryRequired'))
        const courseInput = {
          title: draft.title.trim() || i18n.getFixedT('en')('instrCourses.untitledCourse'),
          categoryId: catId,
          level: draft.level,
          price: Number(draft.price) || 0,
          duration: totalMinutes,
          hasCertificate: draft.hasCertificate,
          status: 'draft' as const
        }
        const { course } = isAdmin
          ? await courseApi.createCourse(token, { ...courseInput, instructorId: currentUser.id })
          : await courseApi.instructorCreateCourse(token, courseInput)
        const saveContent = isAdmin
          ? courseApi.saveCourseContent
          : courseApi.instructorSaveCourseContent
        await saveContent(token, course.id, toContentInput({ ...draft, status: draft.status }, course.id))
        localStorage.removeItem(key)
        nav(`/instructor/courses/${course.id}/edit`, { replace: true })
      } else {
        throw new Error(i18n.t('instrCourses.signInToSave'))
      }
      setSaveState('saved')
      toast(t('instrCourses.draftSaved'), t('instrCourses.draftSavedBody'))
    } catch (err) {
      setSaveState('dirty')
      if (isStale(err)) return setConflict(true)
      toast(t('instrCourses.saveFailed'), err instanceof Error ? err.message : t('admin.errorGeneric'), 'error')
    } finally {
      savingRef.current = false
    }
  }

  const publish = async () => {
    if (!complete) {
      toast(t('instrCourses.publishWarning'), '', 'info')
      setTab('preview')
      return
    }
    if (savingRef.current) return
    savingRef.current = true
    // Only admins publish; the server sends anyone else's course to review, or
    // leaves it live if an admin already published it.
    const published: StudioDraft = { ...draft, status: isAdmin ? 'published' : 'pending' }
    let saved: { course: { status: CourseStatus } }
    // The draft as it is: its status changes only when the server confirms it.
    localStorage.setItem(key, JSON.stringify(draft))
    setSaveState('saving')
    const token = getStoredToken()
    try {
      await loadTitles()
      if (isEdit && id && token) {
        saved = await saveExisting(token, id, published)
      } else if (token && currentUser) {
        const catId = draft.categoryId || categories[0]?.id
        if (!catId) throw new Error(t('instrCourses.categoryRequired'))
        const courseInput = {
          title: published.title.trim() || i18n.getFixedT('en')('instrCourses.untitledCourse'),
          categoryId: catId,
          level: published.level,
          price: Number(published.price) || 0,
          duration: totalMinutes,
          hasCertificate: published.hasCertificate,
          status: 'draft' as const
        }
        const { course } = isAdmin
          ? await courseApi.createCourse(token, { ...courseInput, instructorId: currentUser.id })
          : await courseApi.instructorCreateCourse(token, courseInput)
        const saveContent = isAdmin
          ? courseApi.saveCourseContent
          : courseApi.instructorSaveCourseContent
        saved = await saveContent(token, course.id, toContentInput(published, course.id))
        localStorage.removeItem(key)
        nav(`/instructor/courses/${course.id}/edit`, { replace: true })
      } else {
        throw new Error(i18n.t('instrCourses.signInToSave'))
      }
      const status = saved.course.status
      setDraft((d) => ({ ...d, status }))
      setSaveState('saved')
      if (status === 'published') toast(t('instrCourses.publishedSuccess'), t('instrCourses.publishedSuccessBody'))
      else toast(t('instrCourses.submitSuccess'), t('instrCourses.submitSuccessBody'))
    } catch (err) {
      setSaveState('dirty')
      if (isStale(err)) return setConflict(true)
      toast(t('instrCourses.publishFailed'), err instanceof Error ? err.message : t('admin.errorGeneric'), 'error')
    } finally {
      savingRef.current = false
    }
  }

  const tabs = [
    { id: 'details' as const, label: t('instrCourses.courseDetails') },
    { id: 'curriculum' as const, label: t('instrCourses.curriculum') },
    { id: 'assessments' as const, label: t('instrCourses.assessmentsHeading') },
    { id: 'faqs' as const, label: t('instrCourses.addFaq') },
    { id: 'preview' as const, label: t('instrCourses.previewCourse') }
  ]

  const saveLabel = saveState === 'saved' ? t('instrCourses.savedJustNow') : saveState === 'saving' ? t('instrCourses.savingChanges') : t('instrCourses.unsavedChanges')

  if (loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-muted">
        <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
        <p className="text-sm">{t('instrCourses.loadingCourse')}</p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <h1 className="font-display text-2xl font-bold text-ink">{t('instrCourses.editCourse')}</h1>
        <p role="alert" className="text-sm text-danger">{loadError}</p>
        <Button variant="outline" onClick={() => nav('/instructor/courses')}><ArrowLeft className="h-4 w-4" /> {t('instrCourses.backToCourses')}</Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <Link to="/instructor/courses" className="flex items-center gap-1 text-sm text-muted hover:text-brand-700"><ArrowLeft className="h-4 w-4" /> {t('instrCourses.backToCourses')}</Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-ink">{isEdit ? t('instrCourses.editCourse') : t('instrCourses.createNewCourse')}</h1>
            <Badge color={draft.status === 'published' ? 'success' : draft.status === 'pending' ? 'warning' : 'line'}>{t(`admin.status_${draft.status}`)}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">{saveLabel}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input type="file" accept=".json,application/json" className="hidden" id="course-draft-import" onChange={(e) => { void importDraft(e.target.files?.[0]); e.currentTarget.value = '' }} />
          <Button variant="outline" onClick={() => document.getElementById('course-draft-import')?.click()}><FilePlus2 className="h-4 w-4" /> {t('instrCourses.import')}</Button>
          <Button variant="outline" onClick={exportDraft}><Download className="h-4 w-4" /> {t('instrCourses.export')}</Button>
          <Button variant="outline" onClick={saveNow}><Save className="h-4 w-4" /> {t('instrCourses.saveDraft')}</Button>
          <Button onClick={publish}>{isAdmin ? t('instrCourses.publish') : t('instrCourses.submitForReview')}</Button>
        </div>
      </div>

      {conflict && (
        <div role="alert" className="flex flex-col gap-3 rounded-card border border-danger bg-paper p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink">{t('instrCourses.changedElsewhere')}</p>
          <Button variant="outline" onClick={() => { void loadFull() }}>{t('instrCourses.reloadCourse')}</Button>
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-none">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={cn('chip shrink-0', tab === tb.id && 'border-brand-500 bg-brand-50 text-brand-700')}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {tab === 'details' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="card space-y-5 p-6">
            <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.courseInformation')}</h2>
            <Input label={t('instrCourses.courseTitle')} value={draft.title} onChange={(e) => patch({ title: e.target.value })} placeholder={t('instrCourses.titlePlaceholder')} />
            <Input label={t('instrCourses.subtitle')} value={draft.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} placeholder={t('instrCourses.subtitlePlaceholder')} />
            <div>
              <label htmlFor="coursestudio-description" className="label-base">{t('instrCourses.description')}</label>
              <textarea id="coursestudio-description" value={draft.description} onChange={(e) => patch({ description: e.target.value })} rows={3} className="input-base" placeholder={t('instrCourses.descriptionPlaceholder')} />
            </div>
            <div>
              <label htmlFor="coursestudio-longdescription" className="label-base">{t('instrCourses.longDescription')}</label>
              <textarea id="coursestudio-longdescription" value={draft.longDescription} onChange={(e) => patch({ longDescription: e.target.value })} rows={5} className="input-base" placeholder={t('instrCourses.longDescriptionPlaceholder')} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="coursestudio-category" className="label-base">{t('instrCourses.category')}</label>
                <select id="coursestudio-category" value={draft.categoryId} onChange={(e) => patch({ categoryId: e.target.value })} className="input-base">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="coursestudio-level" className="label-base">{t('instrCourses.level')}</label>
                <select id="coursestudio-level" value={draft.level} onChange={(e) => patch({ level: e.target.value as StudioDraft['level'] })} className="input-base">
                  {(['Beginner', 'Intermediate', 'Advanced'] as const).map((l) => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="coursestudio-language" className="label-base">{t('instrCourses.language')}</label>
                <input id="coursestudio-language" value={draft.language} onChange={(e) => patch({ language: e.target.value })} className="input-base" placeholder={t('instrCourses.languagePlaceholder')} />
              </div>
            </div>

            <div>
              <label className="label-base">{t('instrCourses.objectives')}</label>
              <p className="mb-2 text-xs text-muted">{t('instrCourses.objectivesBody')}</p>
              <div className="space-y-2">
                {draft.objectives.map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <ListChecks className="h-4 w-4 shrink-0 text-success" />
                    <input aria-label={t('instrCourses.objectivePlaceholder')} value={o} onChange={(e) => setDraft((d) => ({ ...d, objectives: d.objectives.map((x, j) => (j === i ? e.target.value : x)) }))} className="input-base py-1.5 text-sm" placeholder={t('instrCourses.objectivePlaceholder')} />
                    <button onClick={() => setDraft((d) => ({ ...d, objectives: d.objectives.filter((_, j) => j !== i) }))} className="rounded p-1.5 text-muted hover:text-danger" aria-label={t('common.remove')}><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
              <Button variant="outline" className="mt-2" onClick={() => setDraft((d) => ({ ...d, objectives: [...d.objectives, ''] }))}><Plus className="h-4 w-4" /> {t('instrCourses.addObjective')}</Button>
            </div>

            <div>
              <label className="label-base">{t('instrCourses.requirementsTitle')}</label>
              <p className="mb-2 text-xs text-muted">{t('instrCourses.requirementsBody')}</p>
              <div className="space-y-2">
                {draft.requirements.map((r, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                    <input aria-label={t('instrCourses.requirementPlaceholder')} value={r} onChange={(e) => setDraft((d) => ({ ...d, requirements: d.requirements.map((x, j) => (j === i ? e.target.value : x)) }))} className="input-base py-1.5 text-sm" placeholder={t('instrCourses.requirementPlaceholder')} />
                    <button onClick={() => setDraft((d) => ({ ...d, requirements: d.requirements.filter((_, j) => j !== i) }))} className="rounded p-1.5 text-muted hover:text-danger" aria-label={t('common.remove')}><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
              <Button variant="outline" className="mt-2" onClick={() => setDraft((d) => ({ ...d, requirements: [...d.requirements, ''] }))}><Plus className="h-4 w-4" /> {t('instrCourses.addRequirement')}</Button>
            </div>
          </div>

          <div className="card h-fit p-6">
            <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.previewCourse')}</h2>
            <p className="mt-1 text-sm text-muted">{t('instrCourses.previewVideoBody')}</p>
            <div className="mt-4 aspect-[16/9] w-full overflow-hidden rounded-card bg-brand-900">
              {draft.previewVideo ? (
                <CoursePreviewPlayer src={draft.previewVideo} poster={draft.thumbnail || undefined} className="h-full w-full object-cover" />
              ) : draft.thumbnail ? (
                <img src={draft.thumbnail} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-brand-200"><ImagePlus className="h-8 w-8" /></div>
              )}
            </div>
            <input aria-label={t('instrCourses.previewVideo')} value={draft.previewVideo ?? ''} onChange={(e) => patch({ previewVideo: e.target.value })} className="input-base mt-3" placeholder={t('instrCourses.previewVideoPlaceholder')} />
            <label className={cn('btn-outline mt-2 w-full cursor-pointer', (!id || uploadingPreview) && 'pointer-events-none opacity-50')}>
              <Video className="h-4 w-4" /> {uploadingPreview ? t('instrCourses.uploading') : t('instrCourses.uploadPreviewVideo')}
              <input type="file" accept="video/mp4,video/webm,video/quicktime,video/ogg" className="hidden" disabled={!id || uploadingPreview} onChange={(e) => { void uploadPreviewVideo(e.target.files?.[0]); e.currentTarget.value = '' }} />
            </label>
            {!id && <p className="mt-2 text-xs text-muted">{t('instrCourses.saveFirstBody')}</p>}
            <details className="mt-4 border-t border-line pt-4" open>
              <summary className="cursor-pointer text-xs font-medium text-muted">{t('instrCourses.coverImage')}</summary>
              <p className="mt-2 text-xs text-muted">{t('instrCourses.coverImageBody')}</p>
              <label className={cn('btn-outline mt-2 w-full cursor-pointer', (!id || uploadingThumbnail) && 'pointer-events-none opacity-50')}>
                <ImagePlus className="h-4 w-4" /> {uploadingThumbnail ? t('instrCourses.uploading') : t('instrCourses.uploadThumbnail')}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={!id || uploadingThumbnail} onChange={(e) => { void uploadThumbnailFile(e.target.files?.[0]); e.currentTarget.value = '' }} />
              </label>
              <input aria-label={t('instrCourses.coverImage')} value={draft.thumbnail} onChange={(e) => patch({ thumbnail: e.target.value })} className="input-base mt-2" placeholder="https://…" />
              <Button variant="outline" className="mt-2 w-full" onClick={() => patch({ thumbnail: placeholderThumb() })}><Sparkles className="h-4 w-4" /> {t('instrCourses.generatePlaceholder')}</Button>
            </details>
          </div>
        </div>
      )}

      {tab === 'curriculum' && (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <div className="card h-fit p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-ink">{t('instrCourses.outline')}</h2>
              <span className="text-xs text-muted">{t('instrCourses.totalContent', { lessons: totalLessons, minutes: totalMinutes })}</span>
            </div>
            <div className="space-y-2">
              {draft.sections.map((s, si) => (
                <div key={s.id} className={cn('rounded-card border p-3', sel?.section === si && !sel?.lesson && 'border-brand-500 bg-brand-50/50')}>
                  <div className="flex items-center gap-2">
                    <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted" />
                    <button onClick={() => setSel({ section: si })} className="min-w-0 flex-1 truncate text-left text-sm font-medium text-ink">{s.title || untitled(draft.language, 'Section', si + 1)}</button>
                    <button onClick={() => moveSection(si, -1)} className="rounded p-1 text-muted hover:text-ink" aria-label={t('instrCourses.moveUp')}><ChevronUp className="h-4 w-4" /></button>
                    <button onClick={() => moveSection(si, 1)} className="rounded p-1 text-muted hover:text-ink" aria-label={t('instrCourses.moveDown')}><ChevronDown className="h-4 w-4" /></button>
                    <button onClick={() => duplicateSection(si)} className="rounded p-1 text-muted hover:text-brand-700" aria-label={t('instrCourses.duplicateSection')} title={t('instrCourses.duplicateSection')}><Copy className="h-4 w-4" /></button>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {s.lessons.map((l, li) => (
                      <button
                        key={l.id}
                        onClick={() => setSel({ section: si, lesson: li })}
                        className={cn('flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs text-muted hover:bg-line/60', sel?.section === si && sel?.lesson === li && 'bg-line/70 text-ink')}
                      >
                        <Video className="h-3.5 w-3.5 shrink-0 text-brand-500" />
                        <span className="min-w-0 flex-1 truncate">{l.title || untitled(draft.language, 'Lesson', li + 1)}</span>
                        {l.type !== 'video' && <Badge color="line">{t(lessonTypeKey(l.type))}</Badge>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <Button variant="outline" className="mt-3 w-full" onClick={addSection}><Plus className="h-4 w-4" /> {t('instrCourses.newSection')}</Button>
          </div>

          <div className="card p-6">
            {sel === null && (
              <div className="py-12 text-center text-muted">
                <Layers className="mx-auto mb-3 h-10 w-10 text-brand-300" />
                <p>{t('instrCourses.selectItemHint')}</p>
              </div>
            )}

            {sel && sel.lesson === undefined && (() => {
              const s = draft.sections[sel.section]
              if (!s) return null
              return (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.sectionTitle')}</h2>
                    <button onClick={() => removeSection(sel.section)} className="flex items-center gap-1 text-sm text-danger hover:underline"><Trash2 className="h-4 w-4" /> {t('common.delete')}</button>
                  </div>
                  <Input aria-label={t('instrCourses.sectionTitle')} value={s.title} onChange={(e) => setSectionTitle(sel.section, e.target.value)} placeholder={t('instrCourses.sectionTitlePlaceholder')} />
                  <div className="space-y-2">
                    {s.lessons.map((l, li) => (
                      <div key={l.id} className="flex items-center gap-2 rounded-card border border-line px-3 py-2">
                        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted" />
                        <button onClick={() => setSel({ section: sel.section, lesson: li })} className="min-w-0 flex-1 truncate text-left text-sm text-ink">{l.title || untitled(draft.language, 'Lesson', li + 1)}</button>
                        <Badge color="brand">{t(lessonTypeKey(l.type))}</Badge>
                        <button onClick={() => moveLesson(sel.section, li, -1)} className="rounded p-1 text-muted hover:text-ink" aria-label={t('instrCourses.moveUp')}><ChevronUp className="h-4 w-4" /></button>
                        <button onClick={() => moveLesson(sel.section, li, 1)} className="rounded p-1 text-muted hover:text-ink" aria-label={t('instrCourses.moveDown')}><ChevronDown className="h-4 w-4" /></button>
                        <button onClick={() => duplicateLesson(sel.section, li)} className="rounded p-1 text-muted hover:text-brand-700" aria-label={t('instrCourses.duplicateLesson')} title={t('instrCourses.duplicateLesson')}><Copy className="h-4 w-4" /></button>
                        <button onClick={() => removeLesson(sel.section, li)} className="rounded p-1 text-muted hover:text-danger" aria-label={t('common.remove')}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                  <Button variant="outline" onClick={() => addLesson(sel.section)}><Plus className="h-4 w-4" /> {t('instrCourses.newLesson')}</Button>
                </div>
              )
            })()}

            {sel && sel.lesson !== undefined && (() => {
              const s = draft.sections[sel.section]
              const l = s?.lessons[sel.lesson]
              if (!s || !l) return null
              return (
                <div className="space-y-5">
                  <button onClick={() => setSel({ section: sel.section })} className="flex items-center gap-1 text-sm text-muted hover:text-brand-700"><ArrowLeft className="h-4 w-4" /> {s.title || untitled(draft.language, 'Section', sel.section + 1)}</button>
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.lessonTitle')}</h2>
                    <button onClick={() => removeLesson(sel.section, sel.lesson!)} className="flex items-center gap-1 text-sm text-danger hover:underline"><Trash2 className="h-4 w-4" /> {t('common.delete')}</button>
                  </div>
                  <Input aria-label={t('instrCourses.lessonTitle')} value={l.title} onChange={(e) => patchLesson(sel.section, sel.lesson!, { title: e.target.value })} placeholder={t('instrCourses.lessonTitlePlaceholder')} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="coursestudio-lessontype" className="label-base">{t('instrCourses.lessonType')}</label>
                      <select id="coursestudio-lessontype" value={l.type} onChange={(e) => patchLesson(sel.section, sel.lesson!, { type: e.target.value as LessonType })} className="input-base">
                        {LESSON_TYPES.map((lt) => <option key={lt} value={lt}>{t(lessonTypeKey(lt))}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="coursestudio-durationminutes" className="label-base">{t('instrCourses.durationMinutes')}</label>
                      <input id="coursestudio-durationminutes" type="number" min={0} value={l.duration} onChange={(e) => patchLesson(sel.section, sel.lesson!, { duration: Number(e.target.value) || 0 })} className="input-base" />
                    </div>
                  </div>
                  {(l.type === 'video' || l.type === 'audio') && (
                    <Input label={t('instrCourses.videoUrl')} value={l.videoUrl ?? ''} onChange={(e) => patchLesson(sel.section, sel.lesson!, { videoUrl: e.target.value })} placeholder={t('instrCourses.videoUrlPlaceholder')} />
                  )}
                  {(l.type === 'pdf' || l.type === 'assignment' || l.type === 'project') && (
                    <Input label={t('instrCourses.resourceUrl')} value={l.resourceUrl ?? ''} onChange={(e) => patchLesson(sel.section, sel.lesson!, { resourceUrl: e.target.value })} placeholder={t('instrCourses.resourceUrlPlaceholder')} />
                  )}
                  <div>
                    <label htmlFor={`lesson-content-${sel.section}-${sel.lesson}`} className="label-base">{t('instrCourses.lessonContent')}</label>
                    <div className="mb-2 flex flex-wrap gap-1 rounded-t-card border border-line bg-paper p-2">
                      <button type="button" className="chip" onClick={() => insertLessonMarkup(sel.section, sel.lesson!, '', ['<h2>', '</h2>'])}>{t('instrCourses.heading')}</button>
                      <button type="button" className="chip" onClick={() => insertLessonMarkup(sel.section, sel.lesson!, '', ['<strong>', '</strong>'])}><strong>{t('instrCourses.bold')}</strong></button>
                      <button type="button" className="chip" onClick={() => insertLessonMarkup(sel.section, sel.lesson!, '', ['<em>', '</em>'])}><em>{t('instrCourses.italic')}</em></button>
                      <button type="button" className="chip" onClick={() => insertLessonMarkup(sel.section, sel.lesson!, '<ul>\n  <li>List item</li>\n</ul>\n')}>{t('instrCourses.list')}</button>
                      <button type="button" className="chip" onClick={() => insertMedia(sel.section, sel.lesson!, 'image')}>{t('instrCourses.addImage')}</button>
                      <button type="button" className="chip" onClick={() => insertMedia(sel.section, sel.lesson!, 'video')}>{t('instrCourses.addVideo')}</button>
                      <button type="button" className="chip" onClick={() => insertMedia(sel.section, sel.lesson!, 'pdf')}>{t('instrCourses.addPdf')}</button>
                      <label className={cn('chip cursor-pointer', uploadingMedia && 'pointer-events-none opacity-50')}>
                        {t(uploadingMedia ? 'instrCourses.uploading' : 'instrCourses.uploadMedia')}
                        <input type="file" accept="image/*,video/*,application/pdf" className="hidden" disabled={uploadingMedia} onChange={(e) => { void uploadLessonFile(sel.section, sel.lesson!, e.target.files?.[0]); e.currentTarget.value = '' }} />
                      </label>
                      <button type="button" className="chip" onClick={() => { const q = window.prompt(i18n.t('instrCourses.promptQuestion')); if (q) { const answer = window.prompt(i18n.t('instrCourses.promptAnswer')); if (answer) insertLessonMarkup(sel.section, sel.lesson!, `<details class="my-4 rounded-lg border p-4"><summary><strong>Knowledge check: ${q.replace(/[<>]/g, '')}</strong></summary><p class="mt-3">${answer.replace(/[<>]/g, '')}</p></details>`) } }}>{t('instrCourses.addQuestion')}</button>
                    </div>
                    <textarea aria-label={t('instrCourses.editorPlaceholder')} id={`lesson-content-${sel.section}-${sel.lesson}`} value={l.content} onChange={(e) => patchLesson(sel.section, sel.lesson!, { content: e.target.value })} rows={14} className="input-base rounded-t-none font-mono text-sm" placeholder={t('instrCourses.editorPlaceholder')} />
                    <p className="mt-1 text-xs text-muted">{t('instrCourses.editorHint')}</p>
                  </div>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {tab === 'assessments' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.assessmentsHeading')}</h2>
              <p className="text-sm text-muted">{t('instrCourses.assessmentsDesc')}</p>
            </div>
            <Button onClick={addAssessment}><Plus className="h-4 w-4" /> {t('instrCourses.newAssessment')}</Button>
          </div>

          {draft.assessments.length === 0 && (
            <div className="card py-12 text-center text-muted">
              <FilePlus2 className="mx-auto mb-3 h-10 w-10 text-brand-300" />
              <p>{t('instrCourses.emptyAssessments')}</p>
            </div>
          )}

          {draft.assessments.map((a, ai) => (
            <div key={a.id} className="card space-y-5 p-6">
              <div className="flex items-end gap-3">
                <Input className="flex-1" label={t('instrCourses.assessmentTitle')} value={a.title} onChange={(e) => patchAssessment(ai, { title: e.target.value })} placeholder={t('instrCourses.assessmentTitlePlaceholder')} />
                <button onClick={() => removeAssessment(ai)} className="rounded p-2 text-muted hover:text-danger" aria-label={t('common.delete')}><Trash2 className="h-4 w-4" /></button>
              </div>
              <textarea aria-label={t('instrCourses.description')} value={a.description} onChange={(e) => patchAssessment(ai, { description: e.target.value })} rows={2} className="input-base" placeholder={t('instrCourses.assessmentDescPlaceholder')} />
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor={`assessment-time-limit-${a.id}`} className="label-base">{t('instrCourses.timeLimit')}</label>
                  <input id={`assessment-time-limit-${a.id}`} type="number" min={1} value={a.timeLimit || ''} onChange={(e) => patchAssessment(ai, { timeLimit: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} placeholder={t('assess.untimed')} className="input-base" />
                </div>
                <div>
                  <label htmlFor={`assessment-passing-score-${a.id}`} className="label-base">{t('instrCourses.passingScore')}</label>
                  <input id={`assessment-passing-score-${a.id}`} type="number" min={0} max={100} value={a.passingScore} onChange={(e) => patchAssessment(ai, { passingScore: Number(e.target.value) || 0 })} className="input-base" />
                </div>
                <div>
                  <label htmlFor={`assessment-retake-limit-${a.id}`} className="label-base">{t('instrCourses.retakeLimit')}</label>
                  <input id={`assessment-retake-limit-${a.id}`} type="number" min={0} value={a.retakeLimit} onChange={(e) => patchAssessment(ai, { retakeLimit: Number(e.target.value) || 0 })} className="input-base" />
                </div>
              </div>

              <div className="space-y-4 border-t border-line pt-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-ink">{t('instrCourses.questions', { count: a.questions.length })}</h3>
                  <Button variant="outline" onClick={() => addQuestion(ai)}><Plus className="h-4 w-4" /> {t('instrCourses.addQuestion')}</Button>
                </div>
                {a.questions.map((q, qi) => (
                  <div key={q.id} className="rounded-card border border-line bg-paper p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <label htmlFor={`coursestudio-questiontext-${q.id}`} className="label-base">{t('instrCourses.questionText')} {qi + 1}</label>
                        <textarea id={`coursestudio-questiontext-${q.id}`} value={q.question} onChange={(e) => patchQuestion(ai, qi, { question: e.target.value })} rows={2} className="input-base" placeholder={t('instrCourses.questionTextPlaceholder')} />
                      </div>
                      <button onClick={() => removeQuestion(ai, qi)} className="mt-6 shrink-0 rounded p-1.5 text-muted hover:text-danger" aria-label={t('common.remove')}><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <div className="mt-3">
                      <label htmlFor={`coursestudio-questiontype-${q.id}`} className="label-base">{t('instrCourses.questionType')}</label>
                      <select id={`coursestudio-questiontype-${q.id}`} value={q.type} onChange={(e) => {
                        const type = e.target.value as AssessmentQuestion['type']
                        patchQuestion(ai, qi, { type, answer: type === 'mc' || type === 'truefalse' ? '0' : '' })
                      }} className="input-base">
                        {QUESTION_TYPES.map((qt) => <option key={qt} value={qt}>{t(questionTypeKey(qt))}</option>)}
                      </select>
                    </div>

                    {(q.type === 'mc' || q.type === 'multi') && (
                      <div className="mt-3 space-y-2">
                        {q.options.map((opt, oi) => {
                          const isCorrect = q.answer.split('|').includes(String(oi))
                          return (
                            <div key={oi} className="flex items-center gap-2">
                              {q.type === 'mc' ? (
                                <input type="radio" name={`q-${q.id}`} checked={q.answer === String(oi)} onChange={() => patchQuestion(ai, qi, { answer: String(oi) })} className="h-4 w-4 accent-brand-500" />
                              ) : (
                                <input type="checkbox" checked={isCorrect} onChange={() => patchQuestion(ai, qi, { answer: isCorrect ? q.answer.split('|').filter((x) => x !== String(oi)).join('|') : [...q.answer.split('|').filter(Boolean), String(oi)].join('|') })} className="h-4 w-4 accent-brand-500" />
                              )}
                              <input aria-label={`${t('instrCourses.option', { n: oi + 1 })}`} value={opt} onChange={(e) => patchQuestion(ai, qi, { options: q.options.map((x, j) => (j === oi ? e.target.value : x)) })} className="input-base py-1.5 text-sm" placeholder={`${t('instrCourses.option', { n: oi + 1 })}`} />
                              <button onClick={() => patchQuestion(ai, qi, { options: q.options.filter((_, j) => j !== oi),
                                answer: q.answer.split('|').filter(x => x && x !== String(oi))
                                  .map(x => Number(x) > oi ? String(Number(x) - 1) : x).join('|') })} className="rounded p-1 text-muted hover:text-danger" aria-label={t('common.remove')}><Trash2 className="h-4 w-4" /></button>
                            </div>
                          )
                        })}
                        <Button variant="outline" className="mt-1" onClick={() => patchQuestion(ai, qi, { options: [...q.options, ''] })}><Plus className="h-4 w-4" /> {t('instrCourses.addOption')}</Button>
                      </div>
                    )}

                    {q.type === 'truefalse' && (
                      <div className="mt-3 flex gap-2">
                        {['0', '1'].map((v, i) => (
                          <label key={v} className={cn('flex flex-1 cursor-pointer items-center gap-2 rounded-card border px-3 py-2 text-sm', q.answer === v ? 'border-brand-500 bg-brand-50 text-ink' : 'border-line text-muted')}>
                            <input type="radio" name={`q-${q.id}`} checked={q.answer === v} onChange={() => patchQuestion(ai, qi, { answer: v })} className="h-4 w-4 accent-brand-500" />
                            {i === 0 ? t('instrCourses.qtypeTruefalse').split(' / ')[0] : t('instrCourses.qtypeTruefalse').split(' / ')[1]}
                          </label>
                        ))}
                      </div>
                    )}

                    {q.type === 'essay' && <p className="mt-2 text-xs text-muted">{t('instrCourses.essayNote')}</p>}

                    {(q.type === 'short' || q.type === 'essay' || q.type === 'fill') && (
                      <div className="mt-3">
                        <label htmlFor={`coursestudio-correctanswer-${q.id}`} className="label-base">{t('instrCourses.correctAnswer')}</label>
                        <input id={`coursestudio-correctanswer-${q.id}`} value={q.answer} onChange={(e) => patchQuestion(ai, qi, { answer: e.target.value })} className="input-base" placeholder={t('instrCourses.questionTextPlaceholder')} />
                      </div>
                    )}

                    <div className="mt-3">
                      <label htmlFor={`coursestudio-explanation-${q.id}`} className="label-base">{t('instrCourses.explanation')}</label>
                      <textarea id={`coursestudio-explanation-${q.id}`} value={q.explanation} onChange={(e) => patchQuestion(ai, qi, { explanation: e.target.value })} rows={2} className="input-base" placeholder={t('instrCourses.explanationPlaceholder')} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'faqs' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.addFaq')}</h2>
              <p className="text-sm text-muted">{t('instrCourses.courseDetails')}</p>
            </div>
            <Button onClick={addFaq}><Plus className="h-4 w-4" /> {t('instrCourses.addFaq')}</Button>
          </div>
          {draft.faqs.length === 0 && (
            <div className="card py-12 text-center text-muted">
              <HelpCircle className="mx-auto mb-3 h-10 w-10 text-brand-300" />
              <p>{t('instrCourses.emptyFaqs')}</p>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {draft.faqs.map((f, fi) => (
              <div key={f.id} className="card space-y-3 p-5">
                <div className="flex items-center gap-2">
                  <Input label={t('instrCourses.faqQuestion')} value={f.q} onChange={(e) => patchFaq(fi, { q: e.target.value })} className="flex-1" />
                  <button onClick={() => removeFaq(fi)} className="mt-5 shrink-0 rounded p-2 text-muted hover:text-danger" aria-label={t('common.remove')}><Trash2 className="h-4 w-4" /></button>
                </div>
                <textarea aria-label={t('instrCourses.faqAnswer')} value={f.a} onChange={(e) => patchFaq(fi, { a: e.target.value })} rows={3} className="input-base" placeholder={t('instrCourses.faqAnswer')} />
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'preview' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="card overflow-hidden">
            <div className="aspect-[16/9] w-full bg-brand-900">
              {preview.previewVideo ? (
                <CoursePreviewPlayer src={preview.previewVideo} poster={preview.thumbnail} className="h-full w-full object-cover" />
              ) : preview.thumbnail ? (
                <img src={preview.thumbnail} alt="" className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className="space-y-4 p-6">
              <div className="flex items-center gap-2">
                <Badge color="brand">{categories.find((c) => c.id === draft.categoryId)?.name}</Badge>
                <Badge color="ink">{preview.level}</Badge>
                {preview.hasCertificate && <Badge color="success">{t('cards.certificate')}</Badge>}
              </div>
              <h2 className="font-display text-2xl font-bold text-ink">{preview.title}</h2>
              {preview.subtitle && <p className="text-muted">{preview.subtitle}</p>}
              <div className="flex items-center gap-4 text-sm text-muted">
                <span className="flex items-center gap-1"><BookOpen className="h-4 w-4" /> {t('instrCourses.totalLessons', { count: totalLessons })} · {t('instrCourses.totalDuration', { duration: formatDuration(totalMinutes) })}</span>
                <span className="flex items-center gap-1"><ListChecks className="h-4 w-4" /> {draft.objectives.filter(Boolean).length} {t('instrCourses.objectives').toLowerCase()}</span>
              </div>
              <div className="flex items-baseline gap-2 border-t border-line pt-4">
                {preview.price === 0 ? (
                  <span className="text-2xl font-bold text-success">{t('common.free')}</span>
                ) : (
                  <>
                    <span className="text-2xl font-bold text-ink">{formatPrice(preview.price)}</span>
                    {preview.discountPrice && <span className="text-muted line-through">{formatPrice(preview.discountPrice)}</span>}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="card h-fit space-y-5 p-6">
            <h2 className="font-display text-lg font-semibold text-ink">{t('instrCourses.checklist')}</h2>
            <ul className="space-y-2">
              {checklist.map((c, i) => (
                <li key={i} className="flex items-center gap-2 text-sm">
                  {c.ok ? <CheckCircle2 className="h-5 w-5 shrink-0 text-success" /> : <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-line" />}
                  <span className={c.ok ? 'text-ink' : 'text-muted'}>{c.label}</span>
                </li>
              ))}
            </ul>
            <Button className="w-full" onClick={publish} disabled={!complete}><Check className="h-4 w-4" /> {isAdmin ? t('instrCourses.publish') : t('instrCourses.submitForReview')}</Button>
            {!complete && <p className="text-center text-xs text-muted">{t('instrCourses.publishWarning')}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
