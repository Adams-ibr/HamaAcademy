import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { type Forum, useLearning } from '../lib/api/learning'
import { Button, SearchInput } from '../components/ui'
import { timeAgo } from '../lib/utils'

export default function Community() {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [params, setParams] = useSearchParams()
  const filter = params.get('course') ?? ''
  const { data, request, saving, error } = useLearning<Forum>('me/forum')
  const topics = data?.topics.filter(d => (!filter || d.courseId === filter) &&
    [d.title, d.author, d.body, ...d.answers.map(a => a.text)].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const post = (discussionId?: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    if (await request({ action: discussionId ? 'reply' : 'post', discussionId, ...Object.fromEntries(new FormData(form)) })) form.reset()
  }
  return <div className="space-y-5">
    <h1 className="font-display text-2xl font-bold">{t('community.title')}</h1>
    <div className="grid gap-3 sm:grid-cols-2">
      <SearchInput value={search} onChange={setSearch} placeholder={t('community.search')} />
      <select aria-label="Filter course" className="input-base" value={filter} onChange={e => setParams(e.target.value ? { course: e.target.value } : {})}>
        <option value="">{t('community.allDiscussions')}</option>
        {data?.courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
    </div>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {!data && !error && <p>Loading…</p>}
    {data && !data.courses.length && <p>Enroll in a course or publish one to join its discussion.</p>}
    {!!data?.courses.length && <form key={filter} className="card space-y-3 p-5" onSubmit={post()}>
      <select name="courseId" aria-label="Post to course" defaultValue={filter} className="input-base" required>
        <option value="">Choose a course</option>
        {data.courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
      <input className="input-base" name="title" placeholder="Question title" required />
      <textarea className="input-base" name="body" placeholder="Describe your question" required />
      <Button variant="primary" type="submit" disabled={saving}>{t('community.ask')}</Button>
    </form>}
    {topics?.length === 0 && <p className="text-muted">{t('community.emptyTitle')}</p>}
    {topics?.map(d => <article key={d.id} className="card space-y-3 break-words p-5">
      <p className="text-sm text-muted">{data?.courses.find(c => c.id === d.courseId)?.title} · {d.author} · {timeAgo(d.createdAt)}</p>
      <h2 className="text-lg font-semibold">{d.title}</h2>
      <p className="whitespace-pre-wrap">{d.body}</p>
      {d.answers.map(a => <div key={a.id} className="rounded-card bg-paper p-3">
        <p className="text-sm text-muted">{a.author} · {timeAgo(a.createdAt)}</p>
        <p className="whitespace-pre-wrap">{a.text}</p>
      </div>)}
      <form className="flex gap-2" onSubmit={post(d.id)}>
        <input className="input-base flex-1" required name="body" placeholder="Your reply" />
        <Button variant="primary" type="submit" disabled={saving}>Reply</Button>
      </form>
    </article>)}
  </div>
}
