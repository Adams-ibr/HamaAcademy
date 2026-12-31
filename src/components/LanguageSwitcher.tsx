import { useTranslation } from 'react-i18next'
import { Check, Globe } from 'lucide-react'
import { LANGUAGES } from '../lib/i18n/languages'
import { cn } from '../lib/utils'
import { useDisclosure } from './useDisclosure'

export function LanguageSwitcher({ className, inline }: { className?: string; inline?: boolean }) {
  const { i18n } = useTranslation()
  const { open, setOpen, id, container, trigger, onBlur, onKeyDown } = useDisclosure()
  const current = LANGUAGES.find((l) => l.code === i18n.language) ?? LANGUAGES[0]

  return (
    <div ref={container} onBlur={onBlur} onKeyDown={onKeyDown} className={cn('relative', className)}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(!open)}
        className="group flex min-h-11 items-center gap-1.5 rounded-full p-2 text-muted transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-50/60 hover:text-ink"
        aria-label={i18n.t('nav.switchLanguage')}
        aria-expanded={open}
        aria-controls={id}
      >
        <Globe className="h-4 w-4 transition-transform duration-500 group-hover:rotate-180" />
        <span className="text-sm" aria-hidden>{current.flag}</span>
        {inline && <span lang={current.code}>{current.label}</span>}
      </button>
      <div id={id} hidden={!open} className={cn('mt-1 rounded-card border border-line bg-surface p-1', !inline && 'absolute right-0 top-full z-50 w-44 shadow-card')}>
        {LANGUAGES.map((l) => (
          <button
            key={l.code}
            type="button"
            lang={l.code}
            aria-pressed={l.code === current.code}
            onClick={() => { void i18n.changeLanguage(l.code); setOpen(false); trigger.current?.focus() }}
            className={cn('flex min-h-11 w-full items-center gap-2 rounded px-3 py-2 text-left text-sm', l.code === current.code ? 'bg-brand-50 text-brand-700' : 'text-ink hover:bg-line/40')}
          >
            <span aria-hidden>{l.flag}</span>
            <span className="flex-1">{l.label}</span>
            {l.code === current.code && <Check className="h-4 w-4" />}
          </button>
        ))}
      </div>
    </div>
  )
}
