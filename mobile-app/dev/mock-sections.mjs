// Forum, messages, assignments, notifications and teaching for dev/mock-api.mjs. The answers follow the SQL functions
// that supabase/functions/auth/learning.ts calls. MOCK_SECTIONS=1 also fills them, and adds test quizzes and an admin.
import { randomUUID } from 'node:crypto'
import { uuid } from './sample-courses.mjs'

const filled = process.env.MOCK_SECTIONS === '1'
const extraCourses = Number(process.env.MOCK_COURSES ?? 0)
const threadLength = Number(process.env.MOCK_MESSAGES ?? 12)

export function mockSections({ users, addUser, enroll, enrollments, enrolled, findCourse, mapCourse, sampleCourses, orders, fail }) {
  const topics = [], mail = [], work = [], notices = [], announcements = []
  /** Set at /mock/section: answers that fail or are slow, by the end of the path. */
  let trouble = { path: '', status: 0, ms: 0, method: '' }
  const now = () => new Date().toISOString()
  const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString()
  const nameOf = id => users.find(u => u.id === id)?.name ?? ''
  const teaches = (user, course) => course?.instructorId === user.id
  const newest = (a, b) => b.createdAt.localeCompare(a.createdAt)

  /** course_forum, as in 202612260002 */
  function forum(user, data) {
    const permitted = sampleCourses.filter(c => enrolled(user, c.id) ||
      (teaches(user, c) && (!c.unpublished || enrollments.some(e => e.courseId === c.id))))
    if (data) {
      const text = String(data.body ?? '').trim()
      if (!text) fail(422, 'Message required')
      const topic = topics.find(row => row.id === data.discussionId)
      const course = data.action === 'reply' ? topic?.courseId : data.courseId
      if (!permitted.some(c => c.id === course)) fail(422, 'Course membership required')
      if (data.action === 'reply') topic.answers.push({ id: randomUUID(), author: user.name, text, createdAt: now() })
      else if (data.action === 'post' && String(data.title ?? '').trim()) {
        topics.push({ id: randomUUID(), courseId: course, title: data.title.trim(), body: text, author: user.name, createdAt: now(), answers: [] })
      } else fail(422, 'Question title required')
    }
    return [200, { courses: permitted.map(({ id, title }) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title)),
      topics: topics.filter(row => permitted.some(c => c.id === row.courseId)).sort(newest) }]
  }

  /** course_mail */
  function messages(user, peer, text) {
    const peers = users.filter(u => u.id !== user.id && enrollments.some(e =>
      (e.userId === user.id && findCourse(e.courseId).instructorId === u.id) || (e.userId === u.id && teaches(user, findCourse(e.courseId)))))
    if (peer) {
      if (!peers.some(p => p.id === peer)) fail(422, 'No shared enrollment')
      if (text !== undefined) {
        const trimmed = text.trim()
        if (!trimmed || [...trimmed].length > 5000) fail(422, 'Enter 1–5000 characters')
        mail.push({ id: randomUUID(), fromId: user.id, toId: peer, text: trimmed, createdAt: now(), read: false })
      }
      mail.forEach(m => { if (m.toId === user.id && m.fromId === peer) m.read = true })
    }
    const between = id => mail.filter(m => (m.fromId === user.id && m.toId === id) || (m.toId === user.id && m.fromId === id))
    return [200, {
      contacts: peers.map(p => {
        const last = between(p.id).at(-1)
        return { id: p.id, name: p.name, title: null, unread: mail.filter(m => m.toId === user.id && m.fromId === p.id && !m.read).length,
          last: last?.text ?? null, at: last?.createdAt ?? null }
      }).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '') || a.name.localeCompare(b.name)),
      messages: peer ? between(peer).map(({ id, text, fromId, createdAt }) => ({ id, text, fromId, createdAt })) : []
    }]
  }

  /** course_work */
  function assignments(user, teaching, data) {
    if (data?.action === 'create') {
      if (!teaching || !teaches(user, findCourse(data.courseId))) fail(422, 'Course owner required')
      if (!/^\s*[+-]?\d+\s*$/.test(String(data.points)) || (data.deadline && Number.isNaN(Date.parse(data.deadline)))) fail(422, 'Invalid request data.')
      if (!String(data.title ?? '').trim() || data.points < 1 || data.points > 10000) fail(422, 'Enter a title and valid points')
      work.push({ id: randomUUID(), courseId: data.courseId, title: data.title.trim(), description: data.description ?? '', points: Number(data.points),
        deadline: data.deadline ?? null, status: 'open', submissions: [] })
    } else if (data?.action === 'submit') {
      const item = work.find(a => a.id === data.assignmentId)
      if (!item || teaching || !enrolled(user, item.courseId)) fail(422, 'Enrollment required')
      if (item.status !== 'open' || (item.deadline && Date.parse(item.deadline) <= Date.now())) fail(422, 'Submissions closed')
      if (item.submissions.some(s => s.userId === user.id)) fail(422, 'Already submitted')
      const link = String(data.link ?? '').trim() || null
      if (link && !/^https?:\/\/\S+$/.test(link)) fail(422, 'Use an HTTP or HTTPS link')
      if (!String(data.text ?? '').trim() && !link) fail(422, 'Enter your answer or a link')
      item.submissions.unshift({ id: randomUUID(), userId: user.id, text: data.text ?? '', link, grade: null, feedback: null, submittedAt: now() })
    } else if (data?.action === 'grade') {
      const item = work.find(a => a.submissions.some(s => s.id === data.submissionId))
      if (!teaching || !item || !teaches(user, findCourse(item.courseId))) fail(422, 'Course owner required')
      if (!/^\s*[+-]?\d+\s*$/.test(String(data.grade))) fail(422, 'Invalid request data.')
      if (data.grade < 0 || data.grade > item.points) fail(422, 'Grade outside point range')
      const answer = item.submissions.find(s => s.id === data.submissionId)
      Object.assign(answer, { grade: Number(data.grade), feedback: data.feedback ?? null })
      notify(answer.userId, 'Assignment graded', `${item.title}: ${answer.grade}/${item.points}`, '/assignments')
    } else if (data) fail(422, 'Invalid assignment action')
    return [200, work.filter(a => teaching ? teaches(user, findCourse(a.courseId)) : enrolled(user, a.courseId))
      .sort((a, b) => (a.deadline ?? '9').localeCompare(b.deadline ?? '9') || a.title.localeCompare(b.title))
      .map(a => ({ ...a, course: findCourse(a.courseId).title, submissions: a.submissions.filter(s => teaching || s.userId === user.id)
        .map(({ userId, ...s }) => ({ ...s, name: nameOf(userId) })) }))]
  }

  /** teaching_report */
  const report = user => [200, {
    students: enrollments.filter(e => teaches(user, findCourse(e.courseId))).map(e => ({ id: e.id, studentId: e.userId, name: nameOf(e.userId),
      title: findCourse(e.courseId).title, courseId: e.courseId, progress: e.progress, status: e.status, enrolledAt: e.enrolledAt })),
    sales: Object.values(orders.filter(o => o.status === 'completed').flatMap(o => o.items.filter(i => i.price > 0 && teaches(user, findCourse(i.courseId)))
      .map(i => ({ courseId: i.courseId, title: i.title, month: o.createdAt.slice(0, 7), gross: i.price }))).reduce((rows, i) => {
      const row = rows[`${i.courseId} ${i.month}`] ??= { ...i, gross: 0, earnings: 0 }
      row.gross += i.gross
      row.earnings += Math.round(i.gross * 70) / 100
      return rows
    }, {})).sort((a, b) => b.month.localeCompare(a.month))
  }]

  function notify(userId, title, message, link, createdAt = now(), read = false) {
    notices.push({ id: randomUUID(), userId, type: 'info', title, message, read, link, createdAt })
  }
  const taught = answer => request => ['admin', 'instructor'].includes(request.user.role) ? answer(request) : fail(403, 'Instructor access required.')

  const routes = {
    'GET /me/forum': ({ user }) => forum(user),
    'POST /me/forum': ({ user, body }) => forum(user, body),
    'GET /me/messages': ({ user, query }) => messages(user, query.get('peer')),
    'POST /me/messages': ({ user, body: { peer, text } }) => !peer || typeof text !== 'string' ? fail(422, 'Choose a recipient and message.') : messages(user, peer, text),
    'GET /me/assignments': ({ user }) => assignments(user, false),
    'POST /me/assignments': ({ user, body }) => assignments(user, false, body),
    'GET /me/notifications': ({ user }) => [200, { notifications: notices.filter(n => n.userId === user.id).sort(newest).slice(0, 50) }],
    'POST /me/notifications/read': ({ user }) => { notices.forEach(n => { if (n.userId === user.id) n.read = true }); return [200, { ok: true }] },
    'GET /me/announcements': () => [200, { announcements: [...announcements].sort(newest).slice(0, 20) }],
    'GET /me/teaching/report': taught(({ user }) => report(user)),
    'GET /me/teaching/assignments': taught(({ user }) => assignments(user, true)),
    'POST /me/teaching/assignments': taught(({ user, body }) => assignments(user, true, body))
  }

  if (filled) seed()
  for (let i = 0; i < extraCourses; i++) {
    const from = sampleCourses[i % 5]
    sampleCourses.push({ ...from, id: uuid(`extra:${i}`), slug: `extra-${i}`, title: `${from.title} ${i + 1}`, assessments: [] })
  }

  function seed() {
    addUser({ id: uuid('user:admin'), name: 'Admin Hama', email: 'admin@hama.test', password: 'hama-test-1', role: 'admin', confirmed: true })
    // Nothing has reached this one yet, for the empty screens.
    addUser({ id: uuid('user:new'), name: 'Sabo Lawal', email: 'new@hama.test', password: 'hama-test-1', confirmed: true })
    const amina = users.find(u => u.email === 'student@hama.test'), aisha = users.find(u => u.email === 'instructor@hama.test')
    const musa = addUser({ id: uuid('instructor:Musa Ibrahim'), name: 'Musa Ibrahim', email: 'musa@hama.test', password: 'hama-test-1', role: 'instructor', confirmed: true })
    const others = ['Bello Ɗanjuma', 'Zainab Ƙofar-Mata', 'Hafsat Abubakar'].map((name, i) =>
      addUser({ id: uuid(`user:${i}`), name, email: `student${i}@hama.test`, password: 'hama-test-1', confirmed: true }))
    const [figma, python] = sampleCourses
    enroll(amina, figma)
    enroll(amina, python)
    others.forEach((user, i) => Object.assign(enroll(user, figma), { progress: [0, 40, 100][i], status: i === 2 ? 'completed' : 'active' }))
    const sale = { ...python, instructorId: aisha.id, id: uuid('course:sold'), slug: 'sold', title: 'Zanen Tambari', price: 7500, discountPrice: undefined, assessments: [] }
    sampleCourses.push(sale)
    ;[0, 40].forEach((days, i) => {
      enroll(others[i], sale)
      orders.push({ id: randomUUID(), userId: others[i].id, total: 7500, status: 'completed', paymentMethod: 'paystack', createdAt: ago(days * 1440),
        items: [{ courseId: sale.id, title: sale.title, price: 7500 }], reference: `HMA-SEED${i}`, answer: 'success', at: 0 })
    })

    const long = 'Na gwada launuka uku a kan allo ɗaya, amma har yanzu ban gamsu da yadda rubutun yake fitowa ba. '.repeat(14).trim()
    topics.push(
      { id: randomUUID(), courseId: figma.id, title: 'Yaya zan zaɓi launi?', body: 'Ina son launi mai kyau don ƙaramin shago. Wane launi ya dace? 🎨', author: 'Bello Ɗanjuma', createdAt: ago(300),
        answers: [{ id: randomUUID(), author: aisha.name, text: 'Fara da launi ɗaya kaɗai, sannan ka ƙara launin toka. ’Yan kasuwa suna son sauƙi.', createdAt: ago(200) }] },
      { id: randomUUID(), courseId: figma.id, title: 'Tambaya mai tsawo', body: `${long}\n\nhttps://www.example.com/${'dogon-adireshi-'.repeat(12)}`, author: 'Zainab Ƙofar-Mata', createdAt: ago(900), answers: [] },
      { id: randomUUID(), courseId: python.id, title: 'print() ba ya aiki', body: 'SyntaxError: invalid syntax', author: 'Hafsat Abubakar', createdAt: ago(60), answers: [] })

    for (let i = threadLength; i > 0; i--) {
      const mine = i % 3 === 0
      mail.push({ id: randomUUID(), fromId: mine ? amina.id : aisha.id, toId: mine ? aisha.id : amina.id, read: i > 2, createdAt: ago(i * 30),
        text: i === 5 ? long : i === 1 ? 'Sabon saƙo: ɓera, ɗaki, ƙofa, ƴaƴa. Ɓ Ɗ Ƙ Ƴ 👍🏾🎉' : `Saƙo na ${threadLength - i + 1}: na ga aikinki, ya yi kyau.` })
    }
    mail.push({ id: randomUUID(), fromId: musa.id, toId: amina.id, text: 'Barka da zuwa darasin Python!', createdAt: ago(5000), read: false })

    const task = (title, days, extra = {}) => work.push({ id: randomUUID(), courseId: figma.id, title, description: 'Zana allo ɗaya, sannan ka rubuta dalilin zaɓin launin.', points: 100,
      deadline: days === null ? null : ago(-days * 1440), status: 'open', submissions: [], ...extra })
    const answer = (user, grade, feedback) => ({ id: randomUUID(), userId: user.id, text: 'Na yi amfani da kore da fari.', link: 'https://www.figma.com/file/abc', grade, feedback, submittedAt: ago(100) })
    task('Allon shiga', 3)
    task('Ba tare da lokaci ba', null)
    task('An makara', -1)
    task('An rufe da wuri', 9, { status: 'closed' })
    task('Yana jiran maki', 5, { submissions: [answer(amina, null, null), answer(others[0], null, null)] })
    task('An ba da maki', -4, { submissions: [answer(amina, 85, 'Aiki mai kyau. Ka ƙara girman rubutu.')] })

    notify(amina.id, 'Assignment graded', 'An ba da maki: 85/100', '/assignments', ago(90))
    notify(amina.id, 'Sabon darasi', 'An ƙara darasi a Tushen Zane da Figma.', '/courses', ago(3000), true)
    announcements.push({ id: randomUUID(), authorName: 'Admin Hama', title: 'Hutun ƙarshen shekara', body: 'Ofishin tallafi zai rufe daga 31 ga Disamba.', createdAt: ago(1200) })

    const quiz = (title, timeLimit, retakeLimit, questions, passingScore = 60) => figma.assessments.push({ id: uuid(`section-quiz:${title}`), title, description: '', timeLimit, passingScore, retakeLimit,
      questions: questions.map((q, i) => ({ id: uuid(`section-quiz:${title}:${i}`), options: [], answer: '', ...q })) })
    const essay = { type: 'essay', question: 'Bayyana dalilin da ya sa sarari yake da muhimmanci a zane.' }
    const choice = { type: 'mc', question: 'Wane launi ne na Hama Academy?', options: ['Kore', 'Ja', 'Shuɗi'], answer: '0' }
    quiz('Jarabawar minti ɗaya', 1, 3, [choice, { type: 'short', question: 'Rubuta sunan harafin ɗ.', answer: 'ɗa' }])
    quiz('Kowane irin tambaya', 0, 2, [choice, { type: 'multi', question: 'Zaɓi haruffa masu ƙugiya.', options: ['ɓ', 'b', 'ƙ'], answer: '0|2' },
      { type: 'truefalse', question: 'Figma manhajar zane ce.', answer: '0' }, { type: 'short', question: 'Cika: ƙaramin ___', answer: 'gida' },
      { type: 'fill', question: 'Launi, layi da ___ su ne tushen zane.', answer: 'sarari' }, essay])
    quiz('Rubutu kaɗai', 0, 1, [essay])
    quiz('Gwaji ɗaya kawai', 30, 1, [choice, choice, choice].map((q, i) => ({ ...q, question: `${i + 1}. ${q.question}` })))
  }

  return {
    routes,
    async before(method, path) {
      const { ms, status } = trouble
      if (!trouble.path || !path.endsWith(trouble.path) || (trouble.method && trouble.method !== method)) return
      if (ms) await new Promise(resolve => setTimeout(resolve, ms))
      if (status) fail(status, 'Could not load or save this information.')
    },
    /** Such as /mock/section?path=/me/forum&status=500&method=POST, or ms=5000. No path ends it. */
    page(url) {
      if (url.pathname !== '/mock/section') return
      const { searchParams: q } = url
      trouble = { path: q.get('path') ?? '', status: Number(q.get('status')), ms: Number(q.get('ms')), method: q.get('method') ?? '' }
      return [200, JSON.stringify(trouble)]
    }
  }
}
