/**
 * DESTRUCTIVE, DEVELOPMENT ONLY.
 *
 * Replaces the sections, lessons, objectives, requirements and FAQs of every
 * sample course found in the database (matched by slug). Replaced lessons get new
 * ids, so learners lose their lesson progress in those courses. Assessments are
 * kept. Never run it against production.
 *
 * Needs the migrations and a service-role key. Run with:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/seed-courses.ts --replace-content
 */

import { COURSES } from '../src/lib/data'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!process.argv.includes('--replace-content')) {
  console.error('This script deletes existing lessons and learner progress. Pass --replace-content to run it on a development database.')
  process.exit(1)
}
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. The anon key cannot write courses.')
  process.exit(1)
}

async function rest(path: string, body?: unknown) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: key!, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${text}`)
  return text ? JSON.parse(text) : null
}

interface StoredAssessment {
  id: string
  title: string
  description: string
  time_limit: number
  passing_score: number
  retake_limit: number
  assessment_questions: Record<string, unknown>[]
}

let failed = 0
for (const course of COURSES) {
  try {
    const [existing] = await rest('courses?select=id,instructor_id,assessments(*,assessment_questions(*))' +
      `&slug=eq.${encodeURIComponent(course.slug)}&assessments.order=position&assessments.assessment_questions.order=position`)
    if (!existing) {
      console.log(`Skipped ${course.slug}: not in the database`)
      continue
    }
    // One transaction. The save deletes whatever is missing from the draft, so
    // send the stored assessments back.
    await rest('rpc/save_curriculum', {
      p_id: existing.id,
      p_actor: existing.instructor_id,
      p_patch: {},
      p_body: {
        sections: course.sections.map((section) => ({
          id: crypto.randomUUID(),
          title: section.title,
          lessons: section.lessons.map((lesson) => ({
            id: crypto.randomUUID(),
            title: lesson.title,
            type: lesson.type,
            duration: lesson.duration || 0,
            content: lesson.content || 'Sample content for this lesson.',
            videoUrl: lesson.videoUrl,
            resourceUrl: lesson.resourceUrl
          }))
        })),
        objectives: course.objectives.map((o) => o.text),
        requirements: course.requirements.map((r) => r.text),
        faqs: course.faqs,
        assessments: (existing.assessments as StoredAssessment[]).map((a) => ({
          id: a.id,
          title: a.title,
          description: a.description,
          timeLimit: a.time_limit,
          passingScore: a.passing_score,
          retakeLimit: a.retake_limit,
          questions: a.assessment_questions.map((q) => ({ ...q, options: q.options ?? [] }))
        }))
      }
    })
    console.log(`Seeded ${course.slug}: ${course.sections.length} sections`)
  } catch (error) {
    failed++
    console.error(`Failed ${course.slug}:`, error instanceof Error ? error.message : error)
  }
}
if (failed) process.exit(1)
