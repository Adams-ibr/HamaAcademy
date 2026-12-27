import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Send } from 'lucide-react'
import { useApp } from '../lib/store'
import { type Mail, useLearning } from '../lib/api/learning'
import { Avatar, Button, FormError, LoadError } from '../components/ui'
import { timeAgo } from '../lib/localFormat'
import { cn } from '../lib/utils'

export default function Messages() {
  const { currentUser, setUnreadMsg } = useApp()
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const peer = params.get('peer') ?? ''
  const [search, setSearch] = useState('')
  const [text, setText] = useState('')
  const { data, request, saving, error } = useLearning<Mail>(`me/messages?peer=${encodeURIComponent(peer)}`, 8000)
  const active = data?.contacts.find(c => c.id === peer)
  const thread = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (data) setUnreadMsg(data.contacts.reduce((total,c) => total + c.unread, 0))
  }, [data, setUnreadMsg])
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [peer, data?.messages.length])
  useEffect(() => { setText('') }, [peer])
  return <div className="space-y-5">
    <h1 className="font-display text-2xl font-bold">{t('msg.title')}</h1>
    {error && (data
      ? <FormError>{error}</FormError>
      : <><LoadError message={error} onRetry={() => void request()} />{peer && <Button variant="outline" onClick={() => setParams({})}>{t('msg.viewContacts')}</Button>}</>)}
    {(data || !error) && <div className="card grid overflow-hidden md:grid-cols-[280px_1fr]">
      <section aria-label={t('msg.viewContacts')} className="max-h-[60vh] overflow-y-auto border-r border-line">
        <div className="p-3"><input type="search" aria-label={t('msg.search')} className="input-base" placeholder={t('msg.search')} value={search} onChange={e => setSearch(e.target.value)} /></div>
        {data && !data.contacts.length && <p className="p-4 text-muted">{t('msg.noContacts')}</p>}
        {data?.contacts.filter(c => c.name.toLowerCase().includes(search.toLowerCase())).map(c =>
          <button key={c.id} type="button" aria-pressed={c.id === peer} disabled={saving} onClick={() => setParams({ peer: c.id })}
            className={cn('flex w-full items-center gap-3 border-t border-line p-4 text-left', c.id === peer && 'bg-brand-50')}>
            <Avatar name={c.name} size="sm" />
            <span className="min-w-0 flex-1"><strong>{c.name}</strong><span className="block truncate text-xs text-muted">{c.last || c.title}</span></span>
            {!!c.unread && <span className="chip">{c.unread}</span>}
          </button>)}
      </section>
      {active ? <div className="min-w-0">
        <h2 className="border-b border-line p-4 font-semibold">{active.name}</h2>
        <div ref={thread} className="h-[45vh] space-y-3 overflow-y-auto bg-paper p-4">
          {data?.messages.map(m => <div key={m.id} className={cn('max-w-[80%] whitespace-pre-wrap break-words rounded-card p-3 text-sm',
            m.fromId === currentUser?.id ? 'ml-auto bg-brand-500 text-white' : 'bg-surface')}>
            {m.text}<p className="mt-1 text-xs opacity-75">{timeAgo(m.createdAt)}</p>
          </div>)}
        </div>
        <form className="flex gap-2 p-3" onSubmit={async e => {
          e.preventDefault()
          if (text.trim() && await request({ peer, text })) setText('')
        }}>
          <input value={text} maxLength={5000} disabled={saving} onChange={e => setText(e.target.value)} placeholder={t('msg.typeMessage')} className="input-base flex-1" />
          <Button variant="primary" type="submit" aria-label={t('msg.send')} disabled={saving || !text.trim()}><Send className="h-4 w-4" /></Button>
        </form>
      </div> : <p className="p-12 text-center text-muted">{t(data ? 'msg.selectConversation' : 'common.loading')}</p>}
    </div>}
  </div>
}
